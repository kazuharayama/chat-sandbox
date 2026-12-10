package main
import ("testing";"net/http";"net/http/httptest";"fmt";"context")
func TestMessages(t *testing.T){
 m,s:=messages(Input{Message:"質問",History:[]Message{{"system","ignore"},{"user","previous"}}},[]Chunk{{"reference","a"},{"second","a"}})
 if len(m)!=3||len(s)!=1||s[0]!="a"||m[2].Content!="質問"{t.Fatalf("unexpected messages: %#v %#v",m,s)}
}
func TestModelStream(t *testing.T){
 server:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){
  if r.URL.Path!="/chat/completions"{t.Errorf("unexpected path %s",r.URL.Path)}
  fmt.Fprint(w,"data: {\"choices\":[{\"delta\":{\"content\":\"hello\"},\"finish_reason\":null}]}\n\ndata: [DONE]\n\n")
 }));defer server.Close();t.Setenv("LLM_BASE_URL",server.URL)
 var result string
 e:=streamModel(context.Background(),[]Message{{"user","hi"}},func(ev Event){result+=ev["content"].(string)})
 if e!=nil||result!="hello"{t.Fatalf("%s %v",result,e)}
}
