(async () => {
  const { last } = await chrome.storage.local.get("last");
  if (!last) return;
  document.getElementById("answer").textContent = last.answer;
  document.getElementById("meta").textContent =
    `${new Date(last.time).toLocaleString()} · ${last.title}`;
  const img = document.getElementById("shot");
  img.src = last.image;
  img.hidden = false;
  document.getElementById("copy").onclick = () => navigator.clipboard.writeText(last.answer);
})();
