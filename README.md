# Cadence · Hosted voice edition

Use this edition instead of the previous standalone HTML file. The browser is a WebRTC client. OpenAI hosts the interviewer and the separate review model. A Cloudflare Worker serves the interface, verifies the class password, negotiates calls and requests reviews. No local agent, Python process, LiveKit account or student API keys are needed. The host pays for provider usage.

## Publish from a browser

1. In https://dash.cloudflare.com/ create a Worker under Workers & Pages. Start with the basic Hello World Worker. Use Edit code, replace the starter with the entire contents of **Cadence-worker.js**, and deploy. This is a self-contained ES module with no imports or runtime packages.
2. On the Worker, open Settings → Variables and Secrets. Add **OPENAI_API_KEY** as a Secret with a project key that has access to Realtime calls, input transcription and the Responses API. Save and deploy. Never put the key in frontend code, a chat, or a public repository.
3. Optionally add a separate long random **SESSION_SECRET** as a Secret. Without it, the Worker signs session cookies using the server-side API secret. Rotating the signing key invalidates old cookies. The requested class password is preconfigured by a salted verifier. Set **SITE_PASSWORD** as a Secret to override it. This shared password is for a small class pilot. It cannot identify individuals.
4. Open the HTTPS URL directly in Chrome or Edge and test it yourself. Wrong password should stay at the gate. On success choose a role and select Start interview → Connect microphone. The interviewer asks the opening question. Speak normally and wait for its reply. End interview stops the microphone, allows pending transcript events to arrive, disconnects, then opens the report. No manual submissions. Confirm that the report contains the final answer before sharing the URL.
5. Before wider use, restrict access and set provider usage limits and Cloudflare rate limiting for /login, /session and /analysis. The included per-instance throttle is only a backstop, not a distributed quota. A valid user can incur API charges. The browser timer is not a billing cap. Test a full-length call on the actual class network. If several students share one public IP, stagger sign-ins or adjust the pilot rate limits.

## Class decision and data

CLASS_TONE_APPROVED defaults to false. After an affirmative class vote only, set that variable to the text true and redeploy. This makes a separate unchecked consent option available for each interview. Both gates must pass. The optional browser analyzer estimates the spread of pitch and volume from short windows of voiced mic input. Only summary numbers reach the reviewer. With insufficient signal the delivery section is omitted. Estimates can include room noise and microphone effects. This is practice coaching, not a measure of competence, personality or emotion.

Audio goes directly to OpenAI during the call. The Worker sends the job brief in the initial session configuration. The review API receives job title, type, level, transcript, timing and any approved summary. Cadence stores no server-side reports or recordings. Responses requests use store:false. Provider retention and platform access logs are separate. Avoid confidential details. Device saving is opt-in, unencrypted, and visible to anyone using that browser profile. Sign-out does not erase saved history. Delete entries from History on shared devices.

The review combines per-answer judgment with measured word count and approximate timing. Pauses are estimated from server playback-stop and candidate speech-start events. They include device/network delay and may include muted time. Four seconds is an attention cue, not a penalty. Interrupted prompts or missing events can leave measurements unavailable. Adjacent same-speaker segments are combined. Transcripts may omit fillers. The reviewer distinguishes filler uses of “like” from comparisons or preferences. More than 12 answers are reviewed in batches, then a final pass selects three priorities. If analysis fails the available transcript is still downloadable and the analysis can be retried.

## Architecture and testing

- ui/voice.mjs defines HostedVoice and HostedAnalyzer. Override the voice factory or analyzer through mount(). ui/turns.mjs owns event order, timing and optional signal analysis.
- server/openai.mjs isolates voice negotiation and structured text inference. VOICE_MODEL, VOICE, TRANSCRIBE_MODEL and REVIEW_MODEL are optional server variables. Defaults are listed in wrangler.toml and the default voice is marin. Check account availability before class. This hosted edition uses OpenAI. Earlier LiveKit experiments are separate and are not required.
- server/analyze.mjs owns the feedback instructions, metric preparation, batching and report validation. server/auth.mjs handles password verification and two-hour sessions. server/worker.mjs is the HTTP entrypoint.
- Run node build.mjs after edits. Deploy the regenerated file as above or with Wrangler and the included configuration. With Node 22, npm test runs dependency-free unit tests. npm install plus npm run test:ui uses Playwright and installed Chrome with simulated media and provider responses. Set TEST_CLASS_PASSWORD to your chosen class password to exercise the default verifier locally. No live provider call was made during development.

References: https://developers.openai.com/api/docs/guides/realtime-webrtc and https://developers.cloudflare.com/workers/configuration/secrets/
