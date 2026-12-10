<?php
use Illuminate\Support\Facades\{Route, DB, Http};
use Illuminate\Http\Request;
use Illuminate\Support\Str;

function sessionRow(?string $id = null, string $title = '新しいチャット') {
    if ($id !== null) {
        abort_unless(Str::isUuid($id), 400, 'Invalid session');
        $row = DB::table('sessions')->where('id', $id)->first();
        abort_unless($row, 404, 'Session not found');
        return $row;
    }
    $id = (string) Str::uuid();
    DB::table('sessions')->insert(['id'=>$id,'title'=>mb_substr($title,0,80)]);
    return DB::table('sessions')->where('id',$id)->first();
}
function saveMessage(string $sid, string $role, string $content, array $sources = []): void {
    DB::table('messages')->insert(['id'=>(string)Str::uuid(),'session_id'=>$sid,'role'=>$role,'content'=>$content,'sources'=>json_encode($sources,JSON_THROW_ON_ERROR)]);
    DB::table('sessions')->where('id',$sid)->update(['updated_at'=>now()]);
}
function messageRows(string $sid) {
    return DB::table('messages')->where('session_id',$sid)->orderBy('created_at')->orderBy('id')->get()->map(function($m) {
        $m->sources=json_decode($m->sources,true,512,JSON_THROW_ON_ERROR);
        return $m;
    });
}
function retrieval(string $method, string $path, array $data = []) {
    $url=rtrim(env('RETRIEVAL_URL','http://retrieval:8080'),'/').$path;
    try {
        $res=Http::connectTimeout(5)->timeout(180)->acceptJson()->send($method,$url,$method==='POST'?['json'=>$data]:[]);
        return response($res->body(),$res->status())->header('Content-Type','application/json');
    } catch (\Throwable $e) { return response()->json(['detail'=>'Retrieval service unavailable'],502); }
}
function prepareChat(Request $r): array {
    $v=$r->validate(['message'=>'required|string|max:12000','session_id'=>'nullable|uuid','language'=>'nullable|string|max:50','use_rag'=>'nullable|boolean','image_base64'=>'nullable|string']);
    abort_if(!empty($v['image_base64']),501,'Vision is not migrated');
    $s=sessionRow($v['session_id']??null,$v['message']);
    $history=messageRows($s->id)->take(-20)->map(fn($m)=>['role'=>$m->role,'content'=>$m->content])->values()->all();
    return [$s->id, ['message'=>$v['message'],'history'=>$history,'language'=>$v['language']??'日本語','use_rag'=>$v['use_rag']??true]];
}
function agentEvents(array $payload): \Generator {
    $url=rtrim(env('AGENT_URL','http://agent:8080'),'/').'/run';
    $res=Http::connectTimeout(5)->timeout(180)->withOptions(['stream'=>true,'read_timeout'=>180])->accept('text/event-stream')->post($url,$payload);
    if (!$res->successful()) throw new \RuntimeException('Agent unavailable');
    $body=$res->toPsrResponse()->getBody();
    $buffer='';
    try {
        while (!$body->eof()) {
            $part=$body->read(4096);
            if ($part==='') { if (!$body->eof()) throw new \RuntimeException('Agent read failed'); break; }
            $buffer.=$part;
            while (($p=strpos($buffer,"\n"))!==false) {
                $line=rtrim(substr($buffer,0,$p),"\r");
                $buffer=substr($buffer,$p+1);
                if (str_starts_with($line,'data: ')) yield json_decode(substr($line,6),true,512,JSON_THROW_ON_ERROR);
            }
        }
    } finally { $body->close(); }
}
function runChat(string $sid,array $payload, callable $emit): array {
    $answer=''; $sources=[]; $done=false;
    foreach(agentEvents($payload) as $event) {
        switch($event['type']??'') {
            case 'token': $answer.=$event['content']; $emit($event); break;
            case 'sources': $sources=$event['sources']; $emit($event); break;
            case 'step': $emit($event); break;
            case 'error': throw new \RuntimeException('Agent execution failed: '.($event['detail']??'unknown'));
            case 'done': $done=true; break 2;
        }
    }
    if (!$done || $answer==='') throw new \RuntimeException('Incomplete agent response');
    DB::transaction(function() use($sid,$payload,$answer,$sources) {
        saveMessage($sid,'user',$payload['message']);
        saveMessage($sid,'assistant',$answer,$sources);
    });
    return ['response'=>$answer,'sources'=>$sources,'session_id'=>$sid];
}
function sse(array $event): void {
    echo 'data: '.json_encode($event,JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE)."\n\n";
    if (ob_get_level()) @ob_flush();
    flush();
}
Route::get('/',fn()=>response()->json(['message'=>'Chat Sandbox polyglot']));
Route::get('/health',function(){DB::select('SELECT 1');return ['status'=>'ok'];});
Route::get('/sessions',fn()=>DB::table('sessions')->orderByDesc('updated_at')->get());
Route::post('/sessions',fn()=>sessionRow());
Route::get('/sessions/{id}',fn($id)=>sessionRow($id));
Route::get('/sessions/{id}/messages',function($id){sessionRow($id);return messageRows($id);});
Route::delete('/sessions/{id}',function($id){sessionRow($id);DB::table('sessions')->where('id',$id)->delete();return ['status'=>'deleted'];});
Route::post('/chat',function(Request $r){
    [$sid,$p]=prepareChat($r);
    try{return runChat($sid,$p,fn($event)=>null);}catch(\Throwable $e){report($e);return response()->json(['detail'=>'Chat failed; check agent logs and model'],502);}
});
Route::post('/chat/stream',function(Request $r){
    [$sid,$p]=prepareChat($r);
    return response()->stream(function()use($sid,$p){
        sse(['type'=>'session','session_id'=>$sid]);
        try{runChat($sid,$p,'sse');sse(['type'=>'done']);}
        catch(\Throwable $e){report($e);sse(['type'=>'error','detail'=>'Chat failed; check agent logs and model']);}
    },200,['Content-Type'=>'text/event-stream','Cache-Control'=>'no-cache','X-Accel-Buffering'=>'no']);
});
Route::post('/upload',function(Request $r){
    $r->validate(['file'=>'required|file|max:1024','document_type'=>'required|in:text,markdown,csv']);
    $file=$r->file('file');$text=file_get_contents($file->getRealPath());
    abort_unless(is_string($text)&&mb_check_encoding($text,'UTF-8')&&!str_contains($text,"\0"),422,'UTF-8 text only');
    return retrieval('POST','/documents',['filename'=>mb_substr(basename($file->getClientOriginalName()),0,255),'text'=>$text]);
});
Route::get('/documents',fn()=>retrieval('GET','/documents'));
Route::delete('/documents/{id}',function($id){abort_unless(Str::isUuid($id),400);return retrieval('DELETE','/documents/'.$id);});
Route::get('/tasks',function(Request $r){$q=DB::table('tasks');if($r->filled('status'))$q->where('status',$r->query('status'));return $q->orderBy('sort_order')->orderBy('created_at')->get();});
Route::post('/tasks',function(Request $r){$v=$r->validate(['title'=>'required|string|max:255','description'=>'nullable|string|max:10000','status'=>'nullable|in:todo,in_progress,done']);$id=(string)Str::uuid();DB::table('tasks')->insert(['id'=>$id,'title'=>$v['title'],'description'=>$v['description']??null,'status'=>$v['status']??'todo']);return DB::table('tasks')->where('id',$id)->first();});
Route::put('/tasks/{id}',function(Request $r,$id){abort_unless(Str::isUuid($id),400);$v=$r->validate(['title'=>'sometimes|required|string|max:255','description'=>'nullable|string|max:10000','status'=>'sometimes|required|in:todo,in_progress,done','sort_order'=>'integer']);$v['updated_at']=now();abort_unless(DB::table('tasks')->where('id',$id)->update($v),404);return DB::table('tasks')->where('id',$id)->first();});
Route::delete('/tasks/{id}',function($id){abort_unless(Str::isUuid($id),400);DB::table('tasks')->where('id',$id)->delete();return ['status'=>'deleted'];});
Route::any('/admin/{path?}',fn()=>response()->json(['detail'=>'Admin and Context Lab not migrated'],501))->where('path','.*');
Route::post('/speech-to-text',fn()=>response()->json(['detail'=>'Speech not migrated'],501));
Route::post('/text-to-speech',fn()=>response()->json(['detail'=>'Speech not migrated'],501));
