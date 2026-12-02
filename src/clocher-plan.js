const planImage = document.querySelector('#clocher-floor-plan');
const planFallback = document.querySelector('#clocher-plan-fallback');

async function displayFloorPlan() {
  const response = await fetch('/appartement-vente/plan.html');
  if (!response.ok) return;

  const salesPage = new DOMParser().parseFromString(await response.text(), 'text/html');
  const plan = salesPage.querySelector('svg.plan');
  if (!plan?.querySelector('.room-labels')) return;

  plan.querySelectorAll('.room-map, #cursor-halo, script, foreignObject').forEach(element => element.remove());
  plan.setAttribute('viewBox', '92 120 650 380');
  plan.setAttribute('width', '1300');
  plan.setAttribute('height', '760');
  const drawing = new Blob([new XMLSerializer().serializeToString(plan)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(drawing);
  try {
    planImage.src = url;
    await planImage.decode();
    planImage.hidden = false;
    planFallback.hidden = true;
  } finally {
    URL.revokeObjectURL(url);
  }
}

if (planImage && planFallback) displayFloorPlan().catch(() => {});
