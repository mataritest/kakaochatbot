AGAEBOM KAKAO CHATBOT

Node.js 22+ / no third-party runtime dependencies
Start: node server.mjs
Test: npm test
Render env: HOST=0.0.0.0, NODE_ENV=production, SKILL_TOKEN=(secret, 24+ chars), NODE_VERSION=22
Health: GET /health
Skill: POST /skill with x-skill-token header
Clinic approval and actual Kakao channel checks are required before live patient use.

Naver TalkTalk
Set TALKTALK_WEBHOOK_TOKEN to an independent random URL-safe secret (at least 32 characters).
In TalkTalk Partner Center > chatbot API, register the HTTPS URL at /talktalk/<TALKTALK_WEBHOOK_TOKEN>.
Subscribe to open and send. The bot replies synchronously to the webhook.
For operator handover, enable Handover in TalkTalk and set TALKTALK_AUTHORIZATION
and TALKTALK_PARTNER_ID in Render to the Send API key and the partner ID from TalkTalk.
Verify welcome, buttons, and handover in a test TalkTalk channel before connecting a live inbox.
