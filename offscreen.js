// 后台 service worker 没法直接写剪贴板，借这个隐藏页面来复制
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen" || msg.type !== "copy") return;
  const buf = document.getElementById("buf");
  buf.value = msg.text;
  buf.select();
  const ok = document.execCommand("copy");
  sendResponse({ ok });
});
