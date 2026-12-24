const sheets = [...document.querySelectorAll(".plan-sheet")];
const viewer = document.querySelector(".plan-viewer");
const stage = viewer.querySelector(".viewer-stage");
const image = stage.querySelector("img");
const count = viewer.querySelector(".viewer-count");
const title = viewer.querySelector(".viewer-title");
const minus = viewer.querySelector(".viewer-minus");
const plus = viewer.querySelector(".viewer-plus");
const close = viewer.querySelector(".viewer-close");
const codes = sheets.map(sheet => sheet.querySelector(".plan-code").textContent);
const maxZoom = 6;
let index = 0;
let zoom = 1;
let drag;
let swipe;

function fit(bounds) {
  const preview = sheets[index].querySelector("img");
  const ratio = preview.getAttribute("width") / preview.getAttribute("height");
  const width = Math.min(bounds.width, bounds.height * ratio);
  image.style.width = width * zoom + "px";
  image.style.height = width * zoom / ratio + "px";
}

// Keep the same point on the drawing under the pointer when zooming.
function magnify(value, pointer) {
  const previous = image.getBoundingClientRect();
  const anchor = stage.getBoundingClientRect();
  const dx = pointer ? pointer.clientX - anchor.left : stage.clientWidth / 2;
  const dy = pointer ? pointer.clientY - anchor.top : stage.clientHeight / 2;
  const px = previous.width ? (anchor.left + dx - previous.left) / previous.width : 0.5;
  const py = previous.height ? (anchor.top + dy - previous.top) / previous.height : 0.5;

  zoom = Math.min(maxZoom, Math.max(1, value));
  if (zoom === 1 && document.activeElement === minus) plus.focus();
  if (zoom === maxZoom && document.activeElement === plus) minus.focus();
  minus.disabled = zoom === 1;
  plus.disabled = zoom === maxZoom;
  stage.classList.toggle("is-zoomed", zoom > 1);
  fit(anchor);
  stage.scrollLeft = px * image.clientWidth - dx;
  stage.scrollTop = py * image.clientHeight - dy;
}

function showSheet(next) {
  index = (next + sheets.length) % sheets.length;
  const sheet = sheets[index];
  const preview = sheet.querySelector("img");
  const name = sheet.querySelector(".plan-title").textContent;
  count.textContent = String(index + 1).padStart(2, "0") + " / " + sheets.length;
  title.textContent = codes[index] + " · " + name;
  image.alt = preview.alt;
  image.src = preview.src;
  if (!viewer.open) viewer.showModal();
  magnify(1);
}

function changeSheet(delta) {
  showSheet(index + delta);
  history.replaceState(history.state, "", "#" + codes[index]);
}

function dismiss() {
  viewer.close();
  if (history.state?.fromAltaPlans) history.back();
  else history.replaceState(history.state, "", location.pathname + location.search);
}

function restore() {
  const target = codes.indexOf(location.hash.slice(1).toUpperCase());
  if (target !== -1) showSheet(target);
  else if (viewer.open) viewer.close();
}

sheets.forEach((sheet, i) => {
  sheet.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !viewer.showModal) return;
    event.preventDefault();
    history.pushState({ fromAltaPlans: true }, "", "#" + codes[i]);
    showSheet(i);
  });
});

viewer.querySelector(".viewer-prev").addEventListener("click", () => changeSheet(-1));
viewer.querySelector(".viewer-next").addEventListener("click", () => changeSheet(1));
minus.addEventListener("click", () => magnify(zoom - 1));
plus.addEventListener("click", () => magnify(zoom + 1));
close.addEventListener("click", dismiss);
viewer.addEventListener("cancel", event => {
  event.preventDefault();
  dismiss();
});

viewer.addEventListener("keydown", event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.shiftKey && zoom > 1 && event.key.startsWith("Arrow")) {
    const horizontal = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const vertical = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    stage.scrollBy(horizontal * 100, vertical * 100);
    event.preventDefault();
    return;
  }
  switch (event.key) {
    case "ArrowLeft": changeSheet(-1); break;
    case "ArrowRight": changeSheet(1); break;
    case "+":
    case "=": magnify(zoom + 1); break;
    case "-": magnify(zoom - 1); break;
    case "0": magnify(1); break;
    default: return;
  }
  event.preventDefault();
});

// At normal size a horizontal swipe turns the page. Zoomed sheets scroll natively on touchscreens.
stage.addEventListener("touchstart", event => {
  swipe = zoom === 1 && event.touches.length === 1 ? event.touches[0] : null;
}, { passive: true });

stage.addEventListener("touchend", event => {
  if (!swipe || event.touches.length) return;
  const dx = event.changedTouches[0].clientX - swipe.clientX;
  const dy = event.changedTouches[0].clientY - swipe.clientY;
  swipe = null;
  if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) changeSheet(dx > 0 ? -1 : 1);
}, { passive: true });

image.addEventListener("pointerdown", event => {
  drag = null;
  if (event.button !== 0 || event.pointerType === "touch") return;
  drag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false };
  image.setPointerCapture(event.pointerId);
});

image.addEventListener("pointermove", event => {
  if (!drag || !image.hasPointerCapture(event.pointerId)) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (Math.hypot(dx, dy) < 4 && !drag.moved) return;
  drag.moved = true;
  if (zoom === 1) return;
  stage.classList.add("is-dragging");
  stage.scrollTo(drag.left - dx, drag.top - dy);
});

image.addEventListener("lostpointercapture", () => stage.classList.remove("is-dragging"));
image.addEventListener("click", event => {
  if (drag?.moved) return;
  magnify(zoom === 1 ? 2 : 1, event);
});

window.addEventListener("resize", () => {
  if (viewer.open) magnify(1);
});
window.addEventListener("popstate", restore);
if (viewer.showModal) restore();
