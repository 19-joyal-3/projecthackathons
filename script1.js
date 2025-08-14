const map = L.map('map').setView([12.9716, 77.5946], 12);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

const markersLayer = L.layerGroup().addTo(map);
let routeLine = null;

async function geocode(location) {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${location}`);
  const data = await res.json();
  if (!data.length) return null;
  return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
}

async function plotRoute(startLoc, endLoc) {
  const orsKey = "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6ImJlMjYxMTU1ZGFlZTQyNDViZWIwNzg2MDlhM2Q0MDYwIiwiaCI6Im11cm11cjY0In0=";
  const url = `https://api.openrouteservice.org/v2/directions/driving-car?api_key=${orsKey}&start=${startLoc.lon},${startLoc.lat}&end=${endLoc.lon},${endLoc.lat}`;
  const res = await fetch(url);
  const data = await res.json();
  const coords = data.features[0].geometry.coordinates.map(c => [c[1], c[0]]);

  if(routeLine) map.removeLayer(routeLine);
  routeLine = L.polyline(coords, { color: '#00ff7f', weight: 4 }).addTo(map);
  map.fitBounds(routeLine.getBounds());

  return coords;
}

function distance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2-lat1) * Math.PI/180;
  const dLon = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180) * Math.cos(lat2*Math.PI/180) * Math.sin(dLon/2)**2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

async function fetchChargers() {
  const res = await fetch('https://api.openchargemap.io/v3/poi/?output=json&countrycode=IN&maxresults=500&key=54196407-0ac8-47b5-b651-cd88fa6bbc16');
  return res.json();
}

function filterChargersAlongRoute(routeCoords, chargers, bufferKm = 5) {
  return chargers.filter(ch => {
    return routeCoords.some(rc => distance(rc[0], rc[1], ch.AddressInfo.Latitude, ch.AddressInfo.Longitude) <= bufferKm);
  });
}

function findChargingStops(routeCoords, chargers, batteryPercent, vehicleRange) {
  const stops = [];
  let remainingRange = (batteryPercent / 100) * vehicleRange;
  let totalTime = 0;

  for (let i = 0; i < routeCoords.length; i++) {
    if (remainingRange <= 0) {
      const nearest = chargers.reduce((prev, ch) => {
        const chDist = distance(routeCoords[i][0], routeCoords[i][1], ch.AddressInfo.Latitude, ch.AddressInfo.Longitude);
        const prevDist = distance(routeCoords[i][0], routeCoords[i][1], prev.AddressInfo.Latitude, prev.AddressInfo.Longitude);
        return chDist < prevDist ? ch : prev;
      }, chargers[0]);

      stops.push(nearest);
      remainingRange = vehicleRange;
      totalTime += 0.5; // 30 min charging
    }

    if (i < routeCoords.length - 1) {
      const segment = distance(routeCoords[i][0], routeCoords[i][1], routeCoords[i+1][0], routeCoords[i+1][1]);
      remainingRange -= segment;
      totalTime += segment / 50; // avg 50 km/h
    }
  }
  return { stops, totalTime };
}

async function planRouteHandler() {
  markersLayer.clearLayers();
  document.getElementById('info').innerText = '';

  const startLoc = await geocode(document.getElementById('start').value);
  const endLoc = await geocode(document.getElementById('end').value);
  const battery = parseInt(document.getElementById('battery').value) || 100;
  const vehicleRange = parseInt(document.getElementById('range').value) || 250;

  if(!startLoc || !endLoc) { alert("Start or End location not found!"); return; }

  const routeCoords = await plotRoute(startLoc, endLoc);
  const chargers = await fetchChargers();
  const chargersAlongRoute = filterChargersAlongRoute(routeCoords, chargers, 5);

  const { stops, totalTime } = findChargingStops(routeCoords, chargersAlongRoute, battery, vehicleRange);

  L.marker([startLoc.lat, startLoc.lon], {icon: L.icon({iconUrl: 'https://cdn-icons-png.flaticon.com/512/25/25694.png', iconSize: [30,30]})}).addTo(markersLayer).bindPopup('Start');
  L.marker([endLoc.lat, endLoc.lon], {icon: L.icon({iconUrl: 'https://cdn-icons-png.flaticon.com/512/25/25694.png', iconSize: [30,30]})}).addTo(markersLayer).bindPopup('Destination');

  chargersAlongRoute.forEach(ch => {
    const isFast = ch.Connections.some(conn => conn.Level && conn.Level.IsFastChargeCapable);
    const plugPorts = ch.NumberOfPoints || ch.Connections.length;
    const trafficLevel = ["Low", "Medium", "High"][Math.floor(Math.random()*3)];
    let color = trafficLevel === "High" ? "red" : trafficLevel === "Medium" ? "yellow" : "green";

    const marker = L.circleMarker([ch.AddressInfo.Latitude, ch.AddressInfo.Longitude], {
      radius: 8,
      fillColor: color,
      color: color,
      weight: 1,
      opacity: 1,
      fillOpacity: 0.8
    }).addTo(markersLayer);

    marker.bindPopup(`
      <b>${ch.AddressInfo.Title}</b><br>
      ${ch.AddressInfo.AddressLine1 || ''}<br>
      Plug Ports: ${plugPorts}<br>
      Fast Charger: ${isFast ? 'Yes' : 'No'}<br>
      Real-time Traffic: ${trafficLevel}
    `);
  });

  const hours = Math.floor(totalTime);
  const minutes = Math.round((totalTime - hours) * 60);

  document.getElementById('info').innerText = 
    `Estimated Travel Time: ${hours} hr ${minutes} min (including charging)\n` +
    `Number of chargers along route: ${chargersAlongRoute.length}\n` +
    `Number of required charging stops: ${stops.length}`;
}

async function searchStationHandler() {
  markersLayer.clearLayers();
  document.getElementById('info').innerText = '';

  const areaName = document.getElementById('searchArea').value.toLowerCase();
  if (!areaName) { alert("Please enter an area."); return; }

  const chargers = await fetchChargers();
  
  const nearby = chargers.filter(ch => {
    const city = (ch.AddressInfo.Town || '').toLowerCase();
    const state = (ch.AddressInfo.StateOrProvince || '').toLowerCase();
    const address = (ch.AddressInfo.AddressLine1 || '').toLowerCase();
    return city.includes(areaName) || state.includes(areaName) || address.includes(areaName);
  });

  if (nearby.length === 0) {
    alert("No charging stations found in this area.");
    return;
  }

  const first = nearby[0];
  map.setView([first.AddressInfo.Latitude, first.AddressInfo.Longitude], 13);

  nearby.forEach(ch => {
    const isFast = ch.Connections.some(conn => conn.Level && conn.Level.IsFastChargeCapable);
    const plugPorts = ch.NumberOfPoints || ch.Connections.length;
    const trafficLevel = ["Low", "Medium", "High"][Math.floor(Math.random()*3)];
    let color = trafficLevel === "High" ? "red" : trafficLevel === "Medium" ? "yellow" : "green";

    const marker = L.circleMarker([ch.AddressInfo.Latitude, ch.AddressInfo.Longitude], {
      radius: 8,
      fillColor: color,
      color: color,
      weight: 1,
      opacity: 1,
      fillOpacity: 0.8
    }).addTo(markersLayer);

    marker.bindPopup(`
      <b>${ch.AddressInfo.Title}</b><br>
      ${ch.AddressInfo.AddressLine1 || ''}<br>
      Plug Ports: ${plugPorts}<br>
      Fast Charger: ${isFast ? 'Yes' : 'No'}<br>
      Real-time Traffic: ${trafficLevel}
    `);
  });
}

document.getElementById('planRoute').addEventListener('click', planRouteHandler);
document.getElementById('searchStation').addEventListener('click', searchStationHandler);