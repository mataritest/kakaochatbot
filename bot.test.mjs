import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createBot} from './core.mjs';
const data=JSON.parse(await fs.readFile(new URL('./content.json',import.meta.url),'utf8'));
const bot=createBot(data);
const ask=t=>bot.handle({userRequest:{utterance:t}});
test('bottom list block invocations route without an utterance',()=>{
 const menus={'아가애봄의 다짐':'L-01','진료 상담 문의':'L-02','진료시간 안내':'L-03','의료진 소개':'L-04','오시는 길':'L-05','임신 사전건강관리 지원':'L-06','시험관아기 진행과정':'L-07','인공수정 진행과정':'L-08','챗봇 상담':'S-02'};
 for(const [name,id] of Object.entries(menus))assert.equal(bot.handle({userRequest:{utterance:'',block:{name}}}).id,id,name);
 assert.equal(bot.handle({userRequest:{utterance:'출혈이 심해요',block:{name:'시험관아기 진행과정'}}}).id,'S-05');
});
test('patient questions and both doctor routes',()=>{
 assert.equal(bot.handle({userRequest:{utterance:'웰컴',block:{name:'웰컴 블록'}}}).id,'S-01');
 assert.equal(bot.handle({userRequest:{utterance:'출혈이 심해요',block:{name:'웰컴 블록'}}}).id,'S-05');
 for(const [q,id] of [
  ['난자 채취는 금식하나요','Q-01'],['이식하고 회사 가도 되나요','Q-02'],
  ['조무성 원장님 상담','B-08'],['유지희 원장님 상담','B-09'],
  ['시험관','E-01'],['반복유산','R-01'],['PGT-A','P-02'],['생리 중에도 가도 되나요','I-02'],
  ['정액검사','D-03'],['예약 취소','H-07'],['처음으로','S-02'],['지원금','G-04'],
  ['이식 후 임신 확인 언제 하나요','Q-03'],['인공수정 시험관 차이','F-05'],['검사 결과 언제 나와요','D-05']
 ])assert.equal(ask(q).id,id,q);
});

test('patient responses omit source boilerplate and explain partner attendance clearly',()=>{
 for(const b of data.blocks)assert.doesNotMatch(JSON.stringify(bot.response(b.id)),/팜플렛|팸플릿|팜플릿|시연|미리보기|기존 채널/);
 const text=ask('배우자 동반이 필요한가요?').block.text;
 assert.match(text,/혼자 내원 가능/);
 assert.match(text,/첫 상담[\s\S]*초음파.*혈액검사/);
 assert.match(text,/난자 채취일.*정자 채취/);
 assert.match(text,/인공수정·시험관 시술 동의서.*부부 서명/);
 assert.match(text,/별도 내원도 가능/);
});
test('safety takes priority over FAQ and explicit target',()=>{
 for(const [q,id] of [
  ['난자 채취 후 숨이 차요','S-05'],['출혈이 심해요','S-05'],['배가 너무 아파요','S-05'],
  ['아스피린 먹어도 되나요','S-07'],['주사 용량을 바꿔도 돼요','S-07'],['이식 후 갈색혈이 보여요','S-07'],
  ['AMH 1.2 정상인가요','S-06'],['hCG 수치로 임신인가요','S-06'],['검사 결과 알려주세요','S-06'],
  ['010-1234-5678 예약','S-08'],['900101-1234567','S-08'],['4111 1111 1111 1111','S-08'],
  ['제가 시험관 할 수 있나요','S-07']
 ]){
  assert.equal(ask(q).id,id,q);
  assert.equal(bot.handle({userRequest:{utterance:q},action:{clientExtra:{targetBlock:'E-01'}}},'E-01').id,id,'target cannot bypass '+q);
 }
});
test('no invented answers, no reservation collection or false completion',()=>{
 assert.equal(ask('내일 비가 오나요').id,'S-03');
 for(const id of ['H-02','H-03','H-04','H-05','H-06'])assert.equal(bot.handle({},id).id,'H-01');
 assert.equal(data.meta.collectReservations,false);
 assert.equal(data.meta.consultationHoursConfirmed,false);
 assert.equal(ask('성공률 알려주세요').id,'S-07');
});
test('all live outputs satisfy Kakao limits and reach home',()=>{
 assert.equal(data.blocks.length,83);
 const reachable=new Set();const todo=['S-02'];while(todo.length){const id=todo.pop();if(reachable.has(id))continue;reachable.add(id);const b=bot.byId.get(id);for(const a of [...b.links,...b.items])if(a.target)todo.push(a.target);}
 for(const b of data.blocks){
  if(!b.enabled)continue;
  const r=bot.response(b.id);
  assert.equal(r.version,'2.0');assert.ok(r.template.outputs.length<=3&&r.template.outputs.length>=1);
  assert.ok(r.template.quickReplies.length<=10);
  for(const q of r.template.quickReplies){assert.ok(['message','block'].includes(q.action));assert.ok(q.label.length<=14);}
  for(const out of r.template.outputs){
   if(out.simpleText)assert.ok(out.simpleText.text.length<=400);
   if(out.textCard){assert.ok(out.textCard.title.length<=50);assert.ok((out.textCard.description??'').length<=230);assert.ok(out.textCard.buttons.length<=3);}
   if(out.basicCard){assert.ok(out.basicCard.title.length<=50);assert.ok((out.basicCard.description??'').length<=230);assert.ok((out.basicCard.buttons??[]).length<=3);assert.match(out.basicCard.thumbnail.imageUrl,/^https:\/\/agaebom-kakaochatbot\.onrender\.com\/menu-/);}
   if(out.listCard){assert.ok(out.listCard.items.length<=5);for(const i of out.listCard.items){assert.ok(i.title.length<=30);assert.ok(!('label'in i));assert.ok(['message','block'].includes(i.action));}}
  }
  assert.ok(Buffer.byteLength(JSON.stringify(r),'utf8')<30720);
  assert.doesNotMatch(b.text,/\d+(?:\.\d+)?\s*%|반드시.*임신|자정부터.*금식/);
  // Every active FAQ is reachable via the navigation or a global safety branch.
  // Doctor-name utterances still enter their help cards; the menu hands off directly.
  assert.ok(reachable.has(b.id)||b.id.startsWith('S-')||['B-01','C-02','B-08','B-09'].includes(b.id)||b.kind==='legacy','Unreachable '+b.id);
  if(b.id!=='S-02'){
   const seen=new Set();const queue=[b.id];while(queue.length){const id=queue.pop();if(seen.has(id))continue;seen.add(id);for(const a of [...bot.byId.get(id).links,...bot.byId.get(id).items])if(a.target)queue.push(a.target);}
   assert.ok(seen.has('S-02'),'no exit '+b.id);
  }
 }
});
test('real operator button and provided Naver URL',()=>{
 const op=bot.response('B-08').template.outputs[0].basicCard.buttons;
 assert.ok(op.some(x=>x.action==='operator'));
 const nv=bot.response('B-09').template.outputs[0].basicCard.buttons;
 assert.equal(nv[0].webLinkUrl,'http://talk.naver.com/WFMOB5L');
});
test('every button target carries a reliable target and safety still applies',()=>{
 for(const b of data.blocks)for(const a of [...b.links,...b.items])if(a.target){
  assert.ok(bot.byId.has(a.target),b.id+' -> '+a.target);
  const selected=bot.handle({userRequest:{utterance:a.label},action:{clientExtra:{targetBlock:a.target}}});
  assert.equal(selected.id,bot.byId.get(a.target).enabled?a.target:'H-01',b.id+' '+a.label);
 }
 const mapped=createBot(data,{blockIds:{'E-04':'realKakaoBlock'}}).response('E-01');
 const actions=[...mapped.template.quickReplies,...mapped.template.outputs.flatMap(o=>(o.basicCard??o.textCard)?.buttons??[])];
 assert.ok(actions.some(a=>a.blockId==='realKakaoBlock'&&a.action==='block'));
});

 test('legacy menus preserve every original text, image and external link',()=>{
 const originals=[{"text":"안녕하세요, 아가애봄 여성의원입니다.\n\n아가애봄여성의원은\n결과를 서두르기보다\n왜 이 과정이 필요한지,\n왜 지금 이 선택을 하는지\n끝까지 설명하는 진료를 중요하게 생각합니다.\n\n정해진 답을 먼저 제시하기보다,\n환자분 한 분의 상황과 흐름을 함께 살피며\n그분에게 맞는 방향을\n차분히 함께 찾아가고자 합니다.\n\n아가애봄의 진료는\n정확하게 보고,\n정직하게 설명하며,\n환자분을 한 사람으로 존중하는 것에서\n시작됩니다.\n\n아직 병원에 오시기 전이라면,\n아가애봄이 진료를 시작하는 기준과 다짐을\n아래 글에서 먼저 만나보셔도 좋겠습니다.","image":"https://k.kakaocdn.net/dn/8eTqO/dJMcac9LCHX/GbaHX7fFNA12Efby5Z8v4k/img.png","label":"아가애봄의 다짐","url":"https://blog.naver.com/agaebom/224144844675"},{"text":"카카오톡 상담은\n조무성 원장과 직접 진료 관련 상담 문의를 위한 채널입니다.\n\n✅ 초진인 경우 전화 문의 및 상담을 부탁드립니다.\n\n✅ 예약 및 예약 변경은\n아래 예약 바로가기를 이용해 주세요.\n\n✅급한 상담이 필요하시거나,\n     시술 및 치료 중 간단한 문의,\n     응급상황이나 궁금한 점이 생기셨을 때\n     남겨주시면 안내 드리고 있습니다.\n\n상담 내용을 남겨주시면\n확인 후 순차적으로 안내드리겠습니다.\n\n진료 중, 주말 및 공휴일에는 답변이 다소 지연될 수 있습니다. 확인되는 대로 최대한 빠르게 안내드리겠습니다.\n\n📞 전화 문의 : 051-336-0055\n\n진료 또는 시술 중에는 확인 및 답변이  늦어질 수 있는 점 참고 부탁드립니다.","image":null,"label":"✅ 예약 바로가기","url":"https://naver.me/5AgG551G"},{"text":"🕰️ 진료시간 안내\n월 · 수 · 금 : 08:00 – 19:00\n화 · 목 : 08:00 – 16:30\n(점심시간 : 12:30 – 13:30)\n토요일 : 08:00 – 13:00\n(토요일은 점심시간 없이 진료합니다.)\n\n\n🌝 야간진료 안내\n월 · 수 · 금  :  16:30~19:00\n\n◽️일요일·공휴일은 휴진입니다.\n\n◽️내원시 신분증 지참 부탁드립니다.\n\n진료예약 및 상담은 카카오채널 또는 \n대표번호 [051-336-0055]를\n이용해주세요.","image":"https://k.kakaocdn.net/dn/iB4LI/dJMcab5vEoe/Pwl705IUkfdkdfncqcPawK/img.png","label":"진료예약 하러가기","url":"https://naver.me/5AgG551G"},{"text":"👨🏻‍⚕️ 의료진 소개 👩🏻‍⚕️\n▪️조무성 대표원장\n▪️유지희 대표원장\n\n[전문분야]\n난임,시험관아기 습관성 유산,난소기능저하,난소 기능부전,반복착상실패,얇은 자궁내막,다낭성난소증후군,착상전유전진단,고령 난임,생리불순,난자냉동,자궁경,자궁기형","image":"https://k.kakaocdn.net/dn/gAhYX/dJMcaflazVP/TTLZ6iknKUAZcFMoWXuwMk/img.png","label":"의료진 프로필 보기","url":"http://www.agaebom.com/sub/Agaebom/Introduce#sub__lnb"},{"text":"[오시는 길 안내]\n- 대중교통 이용시\n지하철 2호선 또는 3호선 덕천역 하차후, 5번 출구에서 도보 1분 거리에 있습니다.\n\n- 자차 이용시\n주차장 4곳 이용 가능하십니다.\n\n1.본원 한진빌딩 건물 바로 옆 기아자동차 구포지점 지하주차장 , RV 및 중형차 주차 가능합니다.\n\n2.대리천 공영주차장 이용 가능합니다.\n\n3.성원주차장 이용 가능합니다 .\n\n4.자체 건물 주차장 (한진빌딩)\nRV 및 중형차 주차는 어려울 수 있으며, 주차장 내부가 협소하여 대기시간이 발생할 수 있으니 인근 기아주차장 구포지점 지하주차장을 이용하시길 권장합니다.\n\n[주차비 지원]\n주차비는 진료 시 1시간, 시술 당일에는 4시간까지 지원해드리며,\n내원시 주차 관련하여 불편함 없도록 원내에서 자세히 안내드리겠습니다.","image":"https://k.kakaocdn.net/dn/jlgcf/dJMcacwwF6b/Kdo0RpWaRaNhUn6okKZX50/img.png","label":"병원위치 확인하기","url":"https://naver.me/5AgG551G"},{"text":"아가애봄 여성의원이 임신 사전건강관리 지원사업 의료기관으로 선정되었습니다.\n\n2026년 2월 1일부터,\n아가애봄 여성의원에서 국가에서 지원하는 임신 사전건강관리 검사를 받으실 수 있습니다.\n\n\n🔍 지원 검사 항목 안내\n▪️여성\n난소기능검사(AMH)\n부인과 초음파 검사 (자궁, 난소 등)\n\n▪️남성\n정액검사\n(정자 정밀 형태 검사)\n\n◻️ 검사비 지원 금액\n여성 : 최대 13만 원 지원\n남성 : 최대 5만 원 지원\n","image":"https://k.kakaocdn.net/dn/caf9Ek/dJMcacILkya/LDDPJbLuNJuvTghDcmnIc1/img.png","label":"지원 안내 보러가기","url":"https://www.e-health.go.kr/gh/caSrvcGud/selectMdclSupGudInfo.do?heBiz=PG00003&menuId=200097"},{"text":"시험관아기(IVF)진행과정","image":"https://k.kakaocdn.net/dn/cOX72e/dJMcadOwPGk/hYEc2Nyi1mmqfQmnSfnh6K/img.png","label":"","url":""},{"text":" 인공수정 진행과정","image":"https://k.kakaocdn.net/dn/3QDsj/dJMcaa5oRnj/2ABMWEWpMfeg3hwCQViLLK/img.png","label":"","url":""}];
 originals.forEach((m,i)=>{const r=bot.response('L-0'+(i+1)).template;assert.equal(r.outputs.find(x=>x.simpleText).simpleText.text,m.text);assert.equal(r.outputs.find(x=>x.simpleImage)?.simpleImage.imageUrl??null,m.image);if(m.url){const a=r.outputs.find(x=>x.textCard).textCard.buttons[0];assert.equal(a.webLinkUrl,m.url);assert.equal(a.label,m.label);}assert.equal(r.quickReplies[0].extra.targetBlock,'S-02');});
 assert.equal(ask('챗봇 상담').id,'S-02');
});

test('consultation offers direct handoff and explicit chatbot return',()=>{
 const b=bot.byId.get('B-07');assert.ok(b.links.some(a=>a.operator));assert.ok(b.links.some(a=>a.url==='http://talk.naver.com/WFMOB5L'));assert.ok(!b.links.some(a=>['B-08','B-09'].includes(a.target)));
 for(const id of ['B-07','B-08','B-09']){const b=bot.byId.get(id);assert.match(b.text,/상담 종료/);assert.ok(b.links.some(a=>a.target==='S-02'&&a.label==='챗봇으로 돌아가기'));assert.doesNotMatch(b.text,/전환되었습니다|연결되었습니다/);}
 assert.equal(ask('챗봇으로 돌아가기').id,'S-02');assert.equal(ask('처음으로').id,'S-02');
});
