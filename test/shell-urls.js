/**
 * The shell's addresses: where the window lives, whose frames may call the
 * bridge, which popup is a sign-in, and what may be handed to the system to
 * open.
 *
 * `main.js` cannot be loaded without Electron, so the rules live in one block
 * of it that has no Electron in it — between `// <shell-urls>` and
 * `// </shell-urls>` — and this evaluates that block exactly as written. Then,
 * because a rule nobody calls protects nothing, it reads the rest of `main.js`
 * as text: the app's address comes from `resolveAppUrl` with `app.isPackaged`,
 * the trusted origins from `trustedOriginsFor`, and no link reaches
 * `shell.openExternal` except through the two functions that guard it.
 *
 * Plain Node: no Electron, no network, nothing started.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");

const NAMES = ["DEFAULT_APP_URL", "BUILT_IN_ORIGINS", "FIREBASE_AUTH_ORIGIN", "AUTH_PATH", "EXTERNAL_SCHEMES", "resolveAppUrl", "trustedOriginsFor", "isSignInUrl", "externalUrl"];

function loadBlock() {
  const open = source.indexOf("// <shell-urls>");
  const close = source.indexOf("// </shell-urls>");
  assert.ok(open !== -1 && close > open, "main.js still marks the block");
  assert.equal(source.indexOf("// <shell-urls>", open + 1), -1, "one block");
  const block = source.slice(open, close);
  // Nothing of Electron, of Node or of the rest of the file: only `URL` and `Set` are handed in.
  for (const banned of [/\brequire\(/, /\bprocess\.\w/, /\bapp\.\w/, /\bshell\.\w/, /\bsession\.\w/, /\bwin\.\w/, /\bHOME\b/, /\bAPP_URL\b/, /\bTRUSTED_ORIGINS\b/]) {
    assert.equal(banned.test(block), false, `the block does not use ${banned}`);
  }
  return vm.runInNewContext(`${block}\n;({ ${NAMES.join(", ")} })`, { URL, Set }, { filename: "main.js#shell-urls" });
}

const rules = loadBlock();
const { DEFAULT_APP_URL, BUILT_IN_ORIGINS, FIREBASE_AUTH_ORIGIN, AUTH_PATH, EXTERNAL_SCHEMES, resolveAppUrl, trustedOriginsFor, isSignInUrl, externalUrl } = rules;

const CHAT = "https://chat.nexoraintelligence.io";
const CHAT_OLD = "https://nexora-chat-sandy.vercel.app";
const CONSOLE = "https://nexoraintelligence.io";
const CONSOLE_OLD = "https://nexora-console-two.vercel.app";

/* ----------------------------------------------------------- the constants */

test("the app lives at chat.nexoraintelligence.io/chat, and its own origins are the two chat addresses — not the console's", () => {
  assert.equal(DEFAULT_APP_URL, `${CHAT}/chat`);
  assert.deepEqual([...BUILT_IN_ORIGINS], [CHAT, CHAT_OLD]);
  assert.ok(Object.isFrozen(BUILT_IN_ORIGINS));
  // Each entry is its own origin: a comparison of origins is a comparison with the list.
  for (const origin of BUILT_IN_ORIGINS) assert.equal(new URL(origin).origin, origin);
  assert.ok(BUILT_IN_ORIGINS.includes(new URL(DEFAULT_APP_URL).origin));
  for (const dropped of [CONSOLE, CONSOLE_OLD]) assert.equal(BUILT_IN_ORIGINS.includes(dropped), false, dropped);
  assert.equal(FIREBASE_AUTH_ORIGIN, "https://nice-azimuth-310713.firebaseapp.com");
  assert.equal(AUTH_PATH, "/__/auth/handler");
  assert.deepEqual([...EXTERNAL_SCHEMES], ["https:", "mailto:"]);
  assert.ok(Object.isFrozen(EXTERNAL_SCHEMES));
});

/* ------------------------------------------------------ NEXORA_DESKTOP_URL */

test("with no override, an installed app and a development run both load the default", () => {
  for (const packaged of [true, false]) {
    for (const nothing of [undefined, "", "   ", null]) {
      assert.deepEqual({ ...resolveAppUrl(nothing, packaged) }, { url: DEFAULT_APP_URL }, `${packaged} ${JSON.stringify(nothing)}`);
    }
  }
});

test("an installed app takes an override only on one of its own origins — any path, nothing else", () => {
  for (const ok of [`${CHAT}/code`, `${CHAT_OLD}/chat`, `${CHAT_OLD}/chat?x=1`, "https://CHAT.nexoraintelligence.io/chat", `${CHAT}:443/chat`]) {
    assert.equal(resolveAppUrl(ok, true).ignored, undefined, ok);
    assert.equal(new URL(resolveAppUrl(ok, true).url).origin, new URL(ok).origin, ok);
  }
  assert.deepEqual({ ...resolveAppUrl(`  ${CHAT_OLD}/chat  `, true) }, { url: `${CHAT_OLD}/chat` }, "trimmed");
  // What comes back is the parsed address — host in lower case, default port dropped — written out here, not computed.
  assert.deepEqual({ ...resolveAppUrl(`${CHAT}/code`, true) }, { url: "https://chat.nexoraintelligence.io/code" });
  assert.deepEqual({ ...resolveAppUrl("https://CHAT.nexoraintelligence.io/chat", true) }, { url: "https://chat.nexoraintelligence.io/chat" });
  assert.deepEqual({ ...resolveAppUrl("https://chat.nexoraintelligence.io:443/chat?x=1", true) }, { url: "https://chat.nexoraintelligence.io/chat?x=1" });
  const refused = [
    "https://evil.example/chat",
    "http://localhost:3000/chat",
    "http://127.0.0.1:3000/chat",
    // The console's origins were trusted before; an installed app no longer loads them.
    `${CONSOLE}/chat`,
    `${CONSOLE_OLD}/chat`,
    // Look-alikes of the app's own.
    "http://chat.nexoraintelligence.io/chat",
    "https://chat.nexoraintelligence.io:8443/chat",
    "https://chat.nexoraintelligence.io.evil.example/chat",
    "https://chat.nexoraintelligence.io./chat",
    "https://chat.nexoraintelligence.io@evil.example/chat",
    "https://evil.example/https://chat.nexoraintelligence.io/chat",
    "https://xchat.nexoraintelligence.io/chat",
    "https://nexora-chat-sandy.vercel.app.evil.example/chat",
    "https://nexora-chat-sandy-evil.vercel.app/chat",
    "https://evil.vercel.app/chat"
  ];
  for (const url of refused) {
    const answer = resolveAppUrl(url, true);
    assert.equal(answer.url, DEFAULT_APP_URL, url);
    assert.match(answer.ignored, /^an installed app only accepts one of its own origins \(https:\/\/chat\.nexoraintelligence\.io, https:\/\/nexora-chat-sandy\.vercel\.app\)$/, url);
    // The reason never repeats the value: it goes to a log.
    assert.equal(answer.ignored.includes("evil"), false, url);
  }
});

test("a development run takes any http(s) address, as before", () => {
  for (const url of ["http://localhost:3000/chat", "http://127.0.0.1:8790/chat", "https://staging.example.com/chat", `${CONSOLE_OLD}/chat`, `${CHAT}/chat`]) {
    assert.deepEqual({ ...resolveAppUrl(url, false) }, { url }, url);
  }
});

test("what is not an http(s) address is never the app's address, installed or not", () => {
  for (const packaged of [true, false]) {
    for (const [url, why] of [
      ["not a url", "it is not a URL"],
      ["//chat.nexoraintelligence.io/chat", "it is not a URL"],
      ["chat.nexoraintelligence.io/chat", "it is not a URL"],
      ["file:///Users/me/evil.html", "it is not an http(s) address"],
      ["javascript:alert(1)", "it is not an http(s) address"],
      ["data:text/html,<script>1</script>", "it is not an http(s) address"],
      ["ftp://chat.nexoraintelligence.io/chat", "it is not an http(s) address"]
    ]) {
      assert.deepEqual({ ...resolveAppUrl(url, packaged) }, { url: DEFAULT_APP_URL, ignored: why }, `${packaged} ${url}`);
    }
  }
});

test("whatever the environment says, an installed app trusts exactly its two origins; a development run adds where it was pointed", () => {
  const hostile = ["https://evil.example/chat", "http://localhost:3000/chat", `${CONSOLE}/chat`, "file:///x", "junk", `${CHAT_OLD}/chat`, undefined];
  for (const override of hostile) {
    const origins = trustedOriginsFor(resolveAppUrl(override, true).url);
    assert.deepEqual([...origins].sort(), [CHAT, CHAT_OLD].sort(), String(override));
  }
  assert.deepEqual([...trustedOriginsFor(resolveAppUrl("http://localhost:3000/chat", false).url)], ["http://localhost:3000", CHAT, CHAT_OLD]);
  assert.deepEqual([...trustedOriginsFor(DEFAULT_APP_URL)], [CHAT, CHAT_OLD]);
});

/* ------------------------------------------------------------- the sign-in */

test("the sign-in popup: this project's Firebase handler, or a trusted origin serving it — https, that path, whole origins", () => {
  const trusted = trustedOriginsFor(DEFAULT_APP_URL);
  const query = "?apiKey=k&appName=%5BDEFAULT%5D&authType=signInViaPopup&providerId=google.com";
  for (const ok of [
    `${FIREBASE_AUTH_ORIGIN}${AUTH_PATH}${query}`,
    `${FIREBASE_AUTH_ORIGIN}${AUTH_PATH}`,
    `https://NICE-AZIMUTH-310713.firebaseapp.com${AUTH_PATH}${query}`,
    `${CHAT}${AUTH_PATH}${query}`,
    `${CHAT_OLD}${AUTH_PATH}${query}`
  ]) {
    assert.equal(isSignInUrl(ok, trusted), true, ok);
  }
  for (const no of [
    // Any other project on firebaseapp.com — which anyone can create.
    `https://evil-project.firebaseapp.com${AUTH_PATH}${query}`,
    `${FIREBASE_AUTH_ORIGIN}${AUTH_PATH}X${query}`,
    `${FIREBASE_AUTH_ORIGIN}${AUTH_PATH}/more${query}`,
    `${CHAT}${AUTH_PATH}.html`,
    `https://nice-azimuth-310713-evil.firebaseapp.com${AUTH_PATH}`,
    `https://nice-azimuth-310714.firebaseapp.com${AUTH_PATH}`,
    `https://evil.nice-azimuth-310713.firebaseapp.com${AUTH_PATH}`,
    `https://firebaseapp.com${AUTH_PATH}`,
    `https://nice-azimuth-310713.firebaseapp.com.evil.example${AUTH_PATH}`,
    `https://nice-azimuth-310713.firebaseapp.com.${AUTH_PATH}`,
    `https://nice-azimuth-310713.web.app${AUTH_PATH}`,
    // The right host over the wrong scheme or port.
    `http://nice-azimuth-310713.firebaseapp.com${AUTH_PATH}`,
    `https://nice-azimuth-310713.firebaseapp.com:8443${AUTH_PATH}`,
    `https://chat.nexoraintelligence.io:8443${AUTH_PATH}`,
    `http://chat.nexoraintelligence.io${AUTH_PATH}`,
    // The right host, another page.
    `${FIREBASE_AUTH_ORIGIN}/`,
    `${FIREBASE_AUTH_ORIGIN}/other${AUTH_PATH}`,
    `${FIREBASE_AUTH_ORIGIN}/?next=${AUTH_PATH}`,
    // The console's origins, no longer trusted; and the providers' own pages, which a popup is never opened at.
    `${CONSOLE}${AUTH_PATH}`,
    `${CONSOLE_OLD}${AUTH_PATH}`,
    "https://accounts.google.com/o/oauth2/auth",
    `https://accounts.google.com${AUTH_PATH}`,
    `https://github.com${AUTH_PATH}`,
    `https://evil.example${AUTH_PATH}`,
    "not a url",
    ""
  ]) {
    assert.equal(isSignInUrl(no, trusted), false, no);
  }
  // A development run's own origin is http: the handler has to be https there too.
  const dev = trustedOriginsFor("http://localhost:3000/chat");
  assert.equal(isSignInUrl(`http://localhost:3000${AUTH_PATH}`, dev), false);
  assert.equal(isSignInUrl(`https://localhost:3000${AUTH_PATH}`, dev), false);
  assert.equal(isSignInUrl(`${FIREBASE_AUTH_ORIGIN}${AUTH_PATH}`, dev), true);
});

/* ------------------------------------------------------- what leaves the app */

test("a link is handed to the system only when it is https: or mailto:", () => {
  assert.equal(externalUrl("https://example.com/a?b=c#d"), "https://example.com/a?b=c#d");
  assert.equal(externalUrl("HTTPS://Example.com"), "https://example.com/");
  assert.equal(externalUrl("mailto:someone@example.com?subject=Hello"), "mailto:someone@example.com?subject=Hello");
  assert.equal(externalUrl(`${CHAT}/chat`), `${CHAT}/chat`);
  for (const no of [
    "http://example.com/",
    "http://localhost:3000/chat",
    "file:///etc/passwd",
    "file:///Applications/Calculator.app",
    "smb://server/share",
    "ftp://example.com/x",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "blob:https://example.com/1234",
    "vscode://file/etc/passwd",
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
    "ms-msdt:/id PCWDiagnostic",
    "tel:+15555550100",
    "sms:+15555550100",
    "ssh://host",
    "about:blank",
    "chrome://settings",
    "//example.com/x",
    "example.com",
    "/chat",
    " https://example.com with a space",
    "",
    "   "
  ]) {
    assert.equal(externalUrl(no), null, no);
  }
  for (const notText of [undefined, null, 42, {}, ["https://example.com"], new URL("https://example.com")]) {
    assert.equal(externalUrl(notText), null, String(notText));
  }
});

/* ------------------------------------------------- the rest of main.js uses them */

test("main.js loads the address `resolveAppUrl` answers for this build, and trusts what `trustedOriginsFor` lists", () => {
  assert.match(source, /\nconst appAddress = resolveAppUrl\(process\.env\.NEXORA_DESKTOP_URL, app\.isPackaged\);\n/);
  assert.match(source, /\nconst APP_URL = appAddress\.url;\nconst HOME = new URL\(APP_URL\);\n/);
  assert.match(source, /\nconst TRUSTED_ORIGINS = new Set\(trustedOriginsFor\(APP_URL\)\);\n/);
  // The environment's address is read in that one place.
  assert.equal(source.split("process.env.NEXORA_DESKTOP_URL").length - 1, 1);
  // No origin is written into the trusted set anywhere else, and the old host-name set is gone.
  assert.equal(/TRUSTED_ORIGINS\.add\(/.test(source), false);
  assert.equal(source.includes("TRUSTED_HOSTNAMES"), false);
  assert.equal(source.includes(".firebaseapp.com\")"), false, "no suffix match on firebaseapp.com");
  assert.match(source, /\nfunction isSignIn\(rawUrl\) \{\n  return isSignInUrl\(rawUrl, \[\.\.\.TRUSTED_ORIGINS\]\);\n\}\n/);
  // The console's origins are named nowhere in the file.
  for (const dropped of [CONSOLE_OLD, `"${CONSOLE}"`]) assert.equal(source.includes(dropped), false, dropped);
});

test("nothing in main.js reaches shell.openExternal except through the two guarded functions", () => {
  const calls = [...source.matchAll(/shell\.openExternal\(([^\n]*)/g)].map((match) => match[1]);
  assert.deepEqual(calls, [
    // `openExternal`: the address `externalUrl` wrote back out.
    "url).catch(() => undefined);",
    // `openPrivacySettings`: macOS's own settings pane, for one of two fixed names.
    "`x-apple.systempreferences:com.apple.preference.security?Privacy_${pane}`).catch(() => undefined);"
  ]);
  const guarded = /\nfunction openExternal\(rawUrl\) \{\n  const url = externalUrl\(rawUrl\);\n  if \(!url\) \{[\s\S]*?\n    return false;\n  \}\n  shell\.openExternal\(url\)\.catch\(\(\) => undefined\);\n  return true;\n\}\n/;
  assert.match(source, guarded);
  assert.match(source, /\nfunction openPrivacySettings\(pane\) \{\n  if \(pane !== "Microphone" && pane !== "Camera"\) return;\n/);
  // Every place a page, a popup or the runtime supplies an address goes through `openExternal`.
  assert.ok(source.split("openExternal(").length - 1 >= 9, "the window-open handlers, will-navigate, the device sign-in and the Help menu");
});
