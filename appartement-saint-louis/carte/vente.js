(() => {
  const apartment = [43.122878, 5.930246];
  const map = L.map('arsenal-map', {scrollWheelZoom: false});
  map.setView(apartment, 16);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  L.control.scale({imperial: false}).addTo(map);

  const points = [
    {position: apartment, initial: 'É', title: 'Appartement Équerre', detail: '6 rue Pierre Semard, 83000 Toulon', css: ''}
  ];
  for (const point of points) {
    const icon = L.divIcon({
      className: 'map-marker ' + point.css,
      html: '<span aria-hidden="true">' + point.initial + '</span>',
      iconSize: [32, 32]
    });
    const marker = L.marker(point.position, {icon, title: point.title}).addTo(map);
    marker.getElement().setAttribute('aria-label', point.title);
    marker.bindPopup('<strong>' + point.title + '</strong><br>' + point.detail);
    marker.bindTooltip(point.title, {direction: 'top', offset: [0, -18], className: 'map-label'});
  }
})();
