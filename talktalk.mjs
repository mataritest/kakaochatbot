const doctorConsultationId = 'B-07';
const consultationBlocks = new Set([doctorConsultationId, 'B-08', 'B-09', 'L-02']);
const legacyOperatorCode = 'talktalk:operator';

function textButton(title, code) {
  return { type: 'TEXT', data: { title: title.slice(0, 18), code } };
}

function formatBlock(block, meta) {
  const title = block.title.slice(0, 200);
  let description = block.text;
  const imageUrl = block.legacyImageUrl
    ?? (block.asset ? new URL(block.asset, meta.assetBaseUrl).href : null);
  const actions = [...block.items, ...block.links];
  if (block.legacyLink) actions.push(block.legacyLink);
  const phones = actions.filter(action => action.phone).map(action => `${action.label} ${action.phone}`);
  if (phones.length) description = [description, phones.join('\n')].filter(Boolean).join('\n\n');

  const buttonList = actions.filter(action => !action.phone).map(action => {
    if (action.operator || consultationBlocks.has(action.target)) {
      return textButton('원장님 상담', doctorConsultationId);
    }
    if (action.url) {
      return {
        type: 'LINK',
        data: { title: action.label.slice(0, 18), url: action.url, mobileUrl: action.url },
      };
    }
    return textButton(action.label, action.target);
  });

  const card = { title };
  if (description) card.description = description.slice(0, 1000);
  if (imageUrl) card.image = { imageUrl };
  if (buttonList.length) card.buttonList = buttonList.slice(0, 10);
  if (Object.keys(card).length === 1) return textReply(title);
  return { event: 'send', compositeContent: { compositeList: [card] } };
}

function textReply(text) {
  return { event: 'send', textContent: { text } };
}

export function createTalkTalkHandler(bot, meta, passToOperator) {
  return async function handleTalkTalk(payload) {
    if (payload.standby) return null;
    if (payload.event === 'open') {
      if (payload.options?.inflow === 'list') return null;
      return formatBlock(bot.byId.get('S-01'), meta);
    }
    if (payload.event !== 'send') return null;

    const utterance = typeof payload.textContent?.text === 'string' ? payload.textContent.text : '';
    const code = payload.textContent?.code;
    const hasAttachment = Boolean(payload.imageContent || payload.fileContent || payload.videoContent);
    if (!utterance.trim() && !hasAttachment) return null;

    const requestedId = typeof code === 'string' && bot.byId.has(code) ? code : undefined;
    const selected = bot.choose({
      userRequest: { utterance, params: { media: hasAttachment } },
    }, requestedId);

    if (selected.reason !== 'safety' && (consultationBlocks.has(selected.id) || code === legacyOperatorCode)) {
      const passed = await passToOperator(payload.user, payload.partner);
      return textReply(passed
        ? `문의 내용을 이 톡톡 채팅방에 남겨주세요. 원장님이 확인 후 답변드립니다.\n\n주민등록번호, 검사 결과지, 처방전 사진 등 민감한 정보는 보내지 말아 주세요. 전화 문의는 ${meta.phone}로 연락해 주세요.`
        : `지금은 톡톡에서 원장님 상담 요청을 받기 어려워요. 병원 전화 ${meta.phone}로 문의해 주세요.`);
    }
    if (selected.id === 'A-03') {
      const doctors = bot.byId.get('A-03');
      return formatBlock({
        ...doctors,
        text: '의료진 소개는 아가애봄여성의원 홈페이지에서 확인하실 수 있어요. 톡톡 문의는 아래 ‘원장님 상담’을 이용해 주세요.',
      }, meta);
    }
    const blockId = selected.id === 'L-03' ? 'C-01' : selected.id;
    return formatBlock(bot.byId.get(blockId), meta);
  };
}

export function createTalkTalkHandover(authorization, partnerId, request = fetch) {
  return async function passToOperator(user, partner) {
    if (!authorization || !partnerId || typeof user !== 'string' || !user || (partner && partner !== partnerId)) {
      return false;
    }
    try {
      const response = await request('https://gw.talk.naver.com/chatbot/v1/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: authorization },
        body: JSON.stringify({
          event: 'handover',
          user,
          partner: partnerId,
          options: { control: 'passThread', targetId: 1 },
        }),
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) return false;
      return (await response.json()).success === true;
    } catch {
      return false;
    }
  };
}
