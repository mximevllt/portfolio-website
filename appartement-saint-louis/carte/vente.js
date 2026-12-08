(() => {
  const apartment = [43.122878, 5.930246];
  const arsenal = [43.122294, 5.928088];
  const map = L.map('arsenal-map', {scrollWheelZoom: false});
  map.fitBounds([apartment, arsenal], {padding: [42, 46], maxZoom: 17});
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  L.control.scale({imperial: false}).addTo(map);

  const points = [
    {position: apartment, initial: 'É', title: 'Appartement Équerre', detail: '6 rue Pierre Semard, 83000 Toulon', css: ''},
    {position: arsenal, initial: 'A', title: 'Arsenal · porte principale', detail: 'Accès à la base navale, selon votre affectation', css: 'is-arsenal'}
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
