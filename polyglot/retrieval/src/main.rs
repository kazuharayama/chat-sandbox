use axum::{extract::{DefaultBodyLimit,Path,State},http::StatusCode,routing::{get,post},Json,Router};
use serde::Deserialize;
use serde_json::{json,Value};
use sqlx::{postgres::PgPoolOptions,PgPool,Row};
use std::{env,time::Duration};
use uuid::Uuid;

#[derive(Clone)]
struct App { db:PgPool,http:reqwest::Client,base:String,model:String,key:String }
type Err=(StatusCode,Json<Value>);
fn fail(code:StatusCode,msg:&str)->Err{(code,Json(json!({"detail":msg})))}
fn internal(e:impl std::fmt::Display)->Err{eprintln!("retrieval error: {e}");fail(StatusCode::INTERNAL_SERVER_ERROR,"retrieval operation failed")}
fn setting(k:&str,d:&str)->String{env::var(k).ok().filter(|s|!s.is_empty()).unwrap_or_else(||d.into())}

fn chunks(s:&str)->Vec<String>{
 let chars:Vec<char>=s.chars().collect();
 if chars.is_empty(){return vec![]}
 let mut out=Vec::new();let mut i=0;
 loop {let end=(i+1000).min(chars.len());out.push(chars[i..end].iter().collect());
 if end==chars.len(){break} i=end-200;}
 out
}
async fn embed(a:&App,text:&str)->Result<String,Err>{
 let mut r=a.http.post(format!("{}/embeddings",a.base.trim_end_matches('/'))).json(&json!({"model":a.model,"input":text}));
 if !a.key.is_empty(){r=r.bearer_auth(&a.key)}
 let v:Value=r.send().await.map_err(internal)?.error_for_status().map_err(internal)?.json().await.map_err(internal)?;
 let xs=v["data"][0]["embedding"].as_array().ok_or_else(||fail(StatusCode::BAD_GATEWAY,"embedding missing"))?;
 if xs.is_empty()||xs.len()>16000||xs.iter().any(|x|x.as_f64().map_or(true,|f|!f.is_finite()||f.abs()>f32::MAX as f64)){
 return Err(fail(StatusCode::BAD_GATEWAY,"invalid embedding"))}
 Ok(format!("[{}]",xs.iter().map(Value::to_string).collect::<Vec<_>>().join(",")))
}
#[derive(Deserialize)]
struct Upload{filename:String,text:String}
async fn upload(State(a):State<App>,Json(u):Json<Upload>)->Result<Json<Value>,Err>{
 if u.filename.trim().is_empty()||u.filename.len()>1024||u.text.trim().is_empty()||u.text.len()>1_048_576{return Err(fail(StatusCode::BAD_REQUEST,"invalid text document"))}
 let parts=chunks(&u.text);
 if parts.len()>160{return Err(fail(StatusCode::PAYLOAD_TOO_LARGE,"too many chunks; split the document"))}
 let mut vectors=Vec::with_capacity(parts.len());for p in &parts{vectors.push(embed(&a,p).await?)}
 let id=Uuid::new_v4();let mut tx=a.db.begin().await.map_err(internal)?;
 sqlx::query("INSERT INTO documents(id,filename,size) VALUES($1,$2,$3)").bind(id).bind(&u.filename).bind(u.text.len() as i64).execute(&mut *tx).await.map_err(internal)?;
 for (i,(p,v)) in parts.iter().zip(vectors.iter()).enumerate(){
 sqlx::query("INSERT INTO chunks(document_id,ordinal,content,model,embedding) VALUES($1,$2,$3,$4,$5::text::vector)").bind(id).bind(i as i32).bind(p).bind(&a.model).bind(v).execute(&mut *tx).await.map_err(internal)?;
 }
 tx.commit().await.map_err(internal)?;
 Ok(Json(json!({"document_id":id,"filename":u.filename,"status":"completed"})))
}
async fn list(State(a):State<App>)->Result<Json<Value>,Err>{
 let rows=sqlx::query("SELECT id,filename,size,extract(epoch from created_at)::float8 AS modified FROM documents ORDER BY created_at DESC").fetch_all(&a.db).await.map_err(internal)?;
 Ok(Json(json!({"documents":rows.iter().map(|r|json!({"document_id":r.get::<Uuid,_>("id"),"filename":r.get::<String,_>("filename"),"size":r.get::<i64,_>("size"),"last_modified":r.get::<f64,_>("modified")})).collect::<Vec<_>>() })))
}
async fn delete_doc(State(a):State<App>,Path(id):Path<Uuid>)->Result<Json<Value>,Err>{
 let n=sqlx::query("DELETE FROM documents WHERE id=$1").bind(id).execute(&a.db).await.map_err(internal)?.rows_affected();
 if n==0{return Err(fail(StatusCode::NOT_FOUND,"document not found"))}Ok(Json(json!({"status":"deleted"})))
}
#[derive(Deserialize)]
struct Search{query:String,k:Option<i64>}
async fn search(State(a):State<App>,Json(s):Json<Search>)->Result<Json<Value>,Err>{
 if s.query.trim().is_empty()||s.query.len()>48000{return Err(fail(StatusCode::BAD_REQUEST,"invalid query"))}
 let count: i64=sqlx::query_scalar("SELECT count(*) FROM chunks WHERE model=$1").bind(&a.model).fetch_one(&a.db).await.map_err(internal)?;
 if count==0{return Ok(Json(json!({"chunks":[]})))}
 let v=embed(&a,&s.query).await?;
 let rows=sqlx::query("SELECT c.content,d.filename,(1-(c.embedding <=> $1::text::vector))::float8 AS score FROM chunks c JOIN documents d ON d.id=c.document_id WHERE c.model=$2 AND vector_dims(c.embedding)=vector_dims($1::text::vector) ORDER BY c.embedding <=> $1::text::vector LIMIT $3").bind(v).bind(&a.model).bind(s.k.unwrap_or(4).clamp(1,20)).fetch_all(&a.db).await.map_err(internal)?;
 Ok(Json(json!({"chunks":rows.iter().map(|r|json!({"content":r.get::<String,_>("content"),"filename":r.get::<String,_>("filename"),"score":r.get::<f64,_>("score")})).collect::<Vec<_>>() })))
}
#[tokio::main]
async fn main(){
 let db=PgPoolOptions::new().max_connections(5).connect(&setting("DATABASE_URL","postgres://sandbox:local-only@db:5432/sandbox")).await.expect("database");
 let app=App{db,http:reqwest::Client::builder().timeout(Duration::from_secs(60)).build().unwrap(),base:setting("EMBEDDING_URL","http://ollama:11434/v1"),model:setting("EMBEDDING_MODEL","nomic-embed-text"),key:setting("EMBEDDING_API_KEY","")};
 let routes=Router::new().route("/health",get(||async{"ok"})).route("/documents",get(list).post(upload)).route("/documents/{id}",axum::routing::delete(delete_doc)).route("/search",post(search)).layer(DefaultBodyLimit::max(8*1024*1024)).with_state(app);
 axum::serve(tokio::net::TcpListener::bind("0.0.0.0:8080").await.unwrap(),routes).await.unwrap();
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn unicode_chunks(){let x="あ".repeat(1801);let p=chunks(&x);assert_eq!(p.iter().map(|v|v.chars().count()).collect::<Vec<_>>(),vec![1000,1000,201]);assert!(chunks("").is_empty());}
}
