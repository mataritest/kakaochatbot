import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBot} from './core.mjs';
import {createTalkTalkHandler, createTalkTalkHandover} from './talktalk.mjs';
process.env.PORT='0';process.env.SKILL_TOKEN='test-only-secret-at-least-24-characters';process.env.KEEP_ALIVE_ENABLED='false';
process.env.TALKTALK_WEBHOOK_TOKEN = 'fake-token-for-local-http-tests-only';
delete process.env.TALKTALK_AUTHORIZATION;
const {server}=await import('./server.mjs');
if(!server.listening)await new Promise(r=>server.once('listening',r));
const base=`http://127.0.0.1:${server.address().port}`;
after(()=>new Promise(r=>server.close(r)));
const headers={'Content-Type':'application/json','x-skill-token':process.env.SKILL_TOKEN};
test('skill HTTP endpoint, authentication, malformed bodies and no cache',async()=>{
 const req=(body,h=headers,p='/skill')=>fetch(base+p,{method:'POST',headers:h,body});
 assert.equal((await fetch(base+'/health')).status,200);
 assert.equal((await req('{}',{'Content-Type':'application/json'})).status,401);
 assert.equal((await req('{')).status,400);
 assert.equal((await req('null')).status,400);
 assert.equal((await req('[]')).status,400);
 assert.equal((await req('{}',headers,'/skill/Z-99')).status,404);
 assert.equal((await req('x'.repeat(33000))).status,413);
 const r=await req(JSON.stringify({userRequest:{utterance:'난자 채취는 금식하나요'}}));
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 const j=await r.json();assert.equal(j.version,'2.0');assert.match(j.template.outputs[0].simpleText.text,/금식/);
 assert.ok(!('userRequest' in j));
 const s=await req(JSON.stringify({userRequest:{utterance:'숨이 차요'}}),headers,'/skill/E-04');
 assert.match((await s.json()).template.outputs[0].simpleText.text,/119/);
 assert.equal((await fetch(base+'/content.json')).status,404);
 assert.equal((await fetch(base+'/.env')).status,404);
 const p=await fetch(base+'/');assert.equal(p.status,200);assert.match(await p.text(),/아가애봄/);
});

test('TalkTalk keeps the shared routing and returns TalkTalk buttons and replies', async () => {
 const endpoint = '/talktalk/' + process.env.TALKTALK_WEBHOOK_TOKEN;
 const post = (body, path = endpoint) => fetch(base + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
 });
 assert.equal((await post({event: 'open'}, '/talktalk/wrong')).status, 404);
 const welcome = (await (await post({event: 'open'})).json()).compositeContent.compositeList[0];
 const menuLink = welcome.buttonList.find(button => button.data.title === '챗봇 메뉴');
 assert.equal(menuLink.data.code, 'S-02');
 assert.deepEqual(welcome.buttonList.map(button => button.data.title), ['챗봇 메뉴', '원장님 상담']);
 const menu = (await (await post({event: 'send', textContent: {
  text: menuLink.data.title, code: menuLink.data.code,
 }})).json()).compositeContent.compositeList[0];
 assert.ok(menu.buttonList.some(button => button.data.title === '검사 안내'));
 const reservation = (await (await post({event: 'send', textContent: {
  text: '예약 안내', code: 'H-01',
 }})).json()).compositeContent.compositeList[0];
 assert.ok(reservation.buttonList.some(button => button.type === 'LINK' &&
  button.data.url.startsWith('https://m.booking.naver.com/')));
 for (const card of [menu, reservation]) {
  assert.ok(card.buttonList.some(button => button.data.title === '원장님 상담'));
  assert.doesNotMatch(JSON.stringify(card), /상담원/);
 }
 const attachments = (await (await post({event: 'send', imageContent: {imageUrl: 'https://example.com/local-test.png'},
  textContent: {text: '예약 안내', code: 'H-01'},
 })).json()).compositeContent.compositeList[0];
 assert.match(attachments.description, /개인정보|검사자료/);
 assert.equal(await (await post({event: 'send', standby: true, textContent: {text: '예약'}})).text(), '');
 assert.equal(await (await post({event: 'open', options: {inflow: 'list'}})).text(), '');
 const fallback = await (await post({event: 'send', textContent: {
  text: '상담원 연결', code: 'talktalk:operator',
 }})).json();
 assert.match(fallback.textContent.text, /051-336-0055/);
 assert.doesNotMatch(fallback.textContent.text, /상담원/);
});

test('TalkTalk doctor consultation goes straight to the inbox, including old buttons', async () => {
 const data = JSON.parse(await readFile(new URL('./content.json', import.meta.url), 'utf8'));
 const bot = createBot(data);
 const calls = [];
 const handle = createTalkTalkHandler(bot, data.meta, async (user, partner) => {
  calls.push([user, partner]);
  return true;
 });
 const send = (textContent, extras = {}) => handle({
  event: 'send', user: 'test-user', partner: 'test-partner', textContent, ...extras,
 });

 for (const trigger of [
  {text: '원장님 상담', code: 'B-07'},
  {text: '원장님 상담'},
  {text: '상담원 연결', code: 'talktalk:operator'},
 ]) {
  const reply = await send(trigger);
  assert.match(reply.textContent.text, /이 톡톡 채팅방에 남겨주세요\. 원장님이 확인 후 답변드립니다/);
  assert.match(reply.textContent.text, /051-336-0055/);
  assert.doesNotMatch(JSON.stringify(reply), /상담원/);
 }
 assert.deepEqual(calls, Array(3).fill(['test-user', 'test-partner']));
 assert.equal(await send({text: '원장님 상담', code: 'B-07'}, {standby: true}), null);
 const protectedReply = await send({text: '원장님 상담', code: 'B-07'}, {imageContent: {}});
 assert.match(protectedReply.compositeContent.compositeList[0].title, /개인정보/);
 assert.equal(calls.length, 3);

 const kakao = bot.handle({}, 'S-01').response;
 assert.match(JSON.stringify(kakao), /상담원·원장님 상담/);
});

test('TalkTalk hands over through the configured partner and handles API failure', async () => {
 let calls = 0;
 const passToOperator = createTalkTalkHandover('test-key', 'test-partner', async (url, options) => {
  calls++;
  assert.equal(url, 'https://gw.talk.naver.com/chatbot/v1/event');
  assert.equal(options.headers.Authorization, 'test-key');
  assert.deepEqual(JSON.parse(options.body), {
   event: 'handover', user: 'fake-user', partner: 'test-partner',
   options: {control: 'passThread', targetId: 1},
  });
  return new Response(JSON.stringify({success: calls === 1}));
 });
 assert.equal(await passToOperator('fake-user', 'other-partner'), false);
 assert.equal(await passToOperator('fake-user'), true);
 assert.equal(await passToOperator('fake-user', 'test-partner'), false);
 assert.equal(calls, 2);
});
