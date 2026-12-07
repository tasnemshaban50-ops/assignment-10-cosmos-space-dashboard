/* ==========================================================================
   COSMOS — Space Dashboard
   --------------------------------------------------------------------------
   Plain JavaScript. No framework, no build step.

   Three sections, three public APIs:

     1) Today in Space  -> NASA APOD
        https://api.nasa.gov/planetary/apod?api_key=KEY[&date=YYYY-MM-DD]

     2) Launches        -> The Space Devs "Launch Library 2"
        https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=10&mode=detailed

     3) Planets         -> Solar System OpenData (through the course proxy)
        https://solar-system-opendata-proxy.vercel.app/api/planets

   The design (index.html + assets/css/style.css) is untouched: every id in
   that markup is used here, and the dynamic content is injected into the
   same containers with the same Tailwind classes the design already uses.

   API key: NASA gives every request a DEMO_KEY (30 requests/hour, 50/day).
   It works out of the box. To use your own key, either edit CONFIG.NASA_API_KEY
   below or open the page with ?apikey=YOUR_KEY at the end of the URL.
   ========================================================================== */

const CONFIG = {
  // NASA APOD -----------------------------------------------------------------
  NASA_API_KEY:
    new URLSearchParams(window.location.search).get('apikey') || 'DEMO_KEY',
  APOD_URL: 'https://api.nasa.gov/planetary/apod',

  // SpaceDevs launches --------------------------------------------------------
  // lldev is the free "dev" server (same API, 15 requests/hour). Swap in
  // https://ll.thespacedevs.com/2.3.0/launches/upcoming/ for the production one.
  LAUNCHES_URL: 'https://lldev.thespacedevs.com/2.3.0/launches/upcoming/',
  LAUNCH_LIMIT: 10,

  // Solar System OpenData -----------------------------------------------------
  PLANETS_URL: 'https://solar-system-opendata-proxy.vercel.app/api/planets',

  // Constants used for the planet numbers -------------------------------------
  AU_IN_KM: 149597870.7,
  EARTH_MASS_KG: 5.97237e24,
};

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);

/** Escape text that comes from an API before it goes into innerHTML. */
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 1234567 -> "1,234,567" */
function num(value, digits = 0) {
  if (value == null || Number.isNaN(Number(value))) return 'N/A';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** 1.496e8 km -> "149.6M km" (planet distances read better that way). */
function millionKm(km) {
  if (km == null) return 'N/A';
  if (km >= 1e6) return `${num(km / 1e6, 1)}M km`;
  return `${num(km)} km`;
}

/** 5.97237e24 -> "5.97 × 10²⁴" (superscript, the way the design prints it). */
const SUPERSCRIPT = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴',
  5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻',
};

function sci(value, digits = 2) {
  if (value == null || Number.isNaN(Number(value))) return 'N/A';
  const [mantissa, exponent] = Number(value).toExponential(digits).split('e');
  const exp = Number(exponent);
  const sup = String(Math.abs(exp))
    .split('')
    .map((d) => SUPERSCRIPT[d] || d)
    .join('');
  return `${mantissa} × 10${exp < 0 ? SUPERSCRIPT['-'] : ''}${sup}`;
}

/** "2026-12-09T23:25:00Z" -> "Dec 9, 2026" */
function formatDate(iso, withTime = false) {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const date = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (!withTime) return date;
  const time = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  return `${date} · ${time} UTC`;
}

/** fetch + JSON + a timeout, so a hanging API never freezes a section. */
async function fetchJson(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('the request timed out');
    if (err instanceof TypeError) {
      throw new Error('the request was blocked or the network dropped');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** A red banner with a retry button, in the same style as the design. */
function showError(container, message, retry) {
  if (!container) return;
  const box = document.createElement('div');
  box.className =
    'error-box bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl p-4 text-sm flex items-start gap-3';
  box.innerHTML = `<i class="fas fa-triangle-exclamation mt-0.5"></i>
    <div class="flex-1">${esc(message)}</div>`;
  if (retry) {
    const btn = document.createElement('button');
    btn.className =
      'px-3 py-1 bg-red-500/20 rounded-lg hover:bg-red-500/30 font-semibold whitespace-nowrap';
    btn.textContent = 'Retry';
    btn.addEventListener('click', () => {
      box.remove();
      retry();
    });
    box.appendChild(btn);
  }
  container.prepend(box);
}

function clearErrors(container) {
  if (!container) return;
  container.querySelectorAll('.error-box').forEach((n) => n.remove());
}

/* ==========================================================================
   1) Navigation between the three sections
   --------------------------------------------------------------------------
   The design ships three <section class="app-section"> blocks. Only the first
   one is visible; the others carry the `hidden` class. The sidebar links carry
   data-section="..." matching each section's data-section attribute.
   ========================================================================== */

const ACTIVE_LINK = ['bg-blue-500/10', 'text-blue-400'];
const IDLE_LINK = ['text-slate-300', 'hover:bg-slate-800'];

function showSection(sectionId) {
  document.querySelectorAll('.app-section').forEach((section) => {
    section.classList.toggle('hidden', section.dataset.section !== sectionId);
  });

  document.querySelectorAll('.nav-link').forEach((link) => {
    const isActive = link.dataset.section === sectionId;
    ACTIVE_LINK.forEach((c) => link.classList.toggle(c, isActive));
    IDLE_LINK.forEach((c) => link.classList.toggle(c, !isActive));
  });

  // On phones the sidebar slides over the page; close it after a choice.
  const sidebar = $('sidebar');
  if (sidebar) sidebar.classList.remove('sidebar-open');
}

function initNavigation() {
  document.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showSection(link.dataset.section);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  const toggle = $('sidebar-toggle');
  const sidebar = $('sidebar');
  if (toggle && sidebar) {
    toggle.addEventListener('click', () => sidebar.classList.toggle('sidebar-open'));
  }

  showSection('today-in-space');
}

/* ==========================================================================
   2) Today in Space — NASA APOD
   --------------------------------------------------------------------------
   GET https://api.nasa.gov/planetary/apod?api_key=KEY
   Optional: &date=YYYY-MM-DD (1995-06-16 .. today), &thumbs=true
   The answer is one object: date, title, explanation, url, hdurl, media_type
   ("image" or "video"), copyright, thumbnail_url.
   ========================================================================== */

const APOD_DATE_MIN = '1995-06-16';

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function apodLongDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** YouTube links only play inside an <iframe> when they use the /embed/ form. */
function toEmbedUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com') && u.searchParams.get('v')) {
      return `https://www.youtube.com/embed/${u.searchParams.get('v')}`;
    }
    if (u.hostname === 'youtu.be') {
      return `https://www.youtube.com/embed${u.pathname}`;
    }
  } catch (err) {
    /* not a URL we can rewrite — use it as it is */
  }
  return url;
}

/** Clear the design's sample text so it is never mistaken for live data. */
function resetApodPlaceholders() {
  const set = (id, value) => {
    const node = $(id);
    if (node) node.textContent = value;
  };
  set('apod-title', 'Loading…');
  set('apod-explanation', "Fetching today's picture from NASA…");
  set('apod-date-detail', '');
  set('apod-copyright', '');
  set('apod-date-info', '—');
  set('apod-media-type', '—');
  if ($('apod-date')) $('apod-date').textContent = 'Astronomy Picture of the Day';

  const image = $('apod-image');
  if (image) image.classList.add('hidden');
  const empty = document.createElement('div');
  empty.id = 'apod-empty';
  empty.className = 'text-center px-6';
  empty.innerHTML = `<i class="fas fa-satellite text-4xl text-slate-600 mb-3"></i>
    <p class="text-slate-400 text-sm">Waiting for NASA…</p>`;
  const container = $('apod-image-container');
  if (container) container.insertBefore(empty, container.firstChild);
}

/** What the big frame shows when the APOD request fails. */
function setApodMessage(text) {
  const container = $('apod-image-container');
  const image = $('apod-image');
  if (image) image.classList.add('hidden');
  let empty = $('apod-empty');
  if (!empty && container) {
    empty = document.createElement('div');
    empty.id = 'apod-empty';
    empty.className = 'text-center px-6';
    container.insertBefore(empty, container.firstChild);
  }
  if (empty) {
    empty.innerHTML = `<i class="fas fa-triangle-exclamation text-4xl text-red-400/70 mb-3"></i>
      <p class="text-slate-300 text-sm">${esc(text)}</p>`;
  }
}

function setApodLoading(isLoading) {
  const loader = $('apod-loading');
  const image = $('apod-image');
  if (loader) loader.classList.toggle('hidden', !isLoading);
  if (image) image.classList.toggle('opacity-40', isLoading);
}

function renderApodMedia(data) {
  const container = $('apod-image-container');
  const image = $('apod-image');
  if (!container || !image) return;

  const oldVideo = $('apod-video');
  if (oldVideo) oldVideo.remove();

  if (data.media_type === 'video') {
    image.classList.add('hidden');
    const frame = document.createElement('iframe');
    frame.id = 'apod-video';
    frame.className = 'w-full h-full';
    frame.src = toEmbedUrl(data.url);
    frame.title = data.title || 'Astronomy Picture of the Day';
    frame.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture';
    frame.allowFullscreen = true;
    container.insertBefore(frame, container.firstChild);
  } else {
    image.classList.remove('hidden');
    image.src = data.hdurl || data.url;
    image.alt = data.title || 'Astronomy Picture of the Day';
  }
}

function renderApod(data) {
  const date = data.date || todayISO();
  const empty = $('apod-empty');
  if (empty) empty.remove();

  if ($('apod-date')) {
    $('apod-date').textContent = `Astronomy Picture of the Day - ${apodLongDate(date)}`;
  }
  if ($('apod-title')) $('apod-title').textContent = data.title || 'Untitled';
  if ($('apod-date-detail')) {
    $('apod-date-detail').innerHTML =
      `<i class="far fa-calendar mr-2"></i>${esc(apodLongDate(date))}`;
  }
  if ($('apod-explanation')) {
    $('apod-explanation').textContent = data.explanation || 'No explanation provided.';
  }
  if ($('apod-copyright')) {
    $('apod-copyright').textContent = data.copyright
      ? `© ${data.copyright}`
      : 'Public domain — NASA';
  }
  if ($('apod-date-info')) $('apod-date-info').textContent = apodLongDate(date);
  if ($('apod-media-type')) {
    $('apod-media-type').textContent =
      data.media_type === 'video' ? 'Video' : 'Image';
  }

  renderApodMedia(data);

  const fullres = $('apod-fullres');
  if (fullres) {
    fullres.onclick = () =>
      window.open(data.hdurl || data.url, '_blank', 'noopener');
  }
}

async function loadApod(date) {
  const section = $('today-in-space');
  clearErrors(section);

  const url = new URL(CONFIG.APOD_URL);
  url.searchParams.set('api_key', CONFIG.NASA_API_KEY);
  url.searchParams.set('thumbs', 'true');
  if (date) url.searchParams.set('date', date);

  setApodLoading(true);
  try {
    const data = await fetchJson(url);
    if (data.error) throw new Error(data.error.message || 'NASA returned an error.');
    renderApod(data);
  } catch (err) {
    if ($('apod-title')) $('apod-title').textContent = 'Picture unavailable';
    if ($('apod-explanation')) {
      $('apod-explanation').textContent =
        'NASA did not return a picture for this date. Use Retry, or pick another date.';
    }
    setApodMessage('NASA did not answer. Check your connection, then retry.');
    showError(
      section.querySelector('.max-w-7xl'),
      `Could not load the APOD image: ${err.message}`,
      () => loadApod(date)
    );
  } finally {
    setApodLoading(false);
  }
}

function initApod() {
  const input = $('apod-date-input');
  const wrapper = document.querySelector('.date-input-wrapper');

  if (input) {
    input.max = todayISO();
    input.min = APOD_DATE_MIN;
    input.value = todayISO();
    if (wrapper) wrapper.dataset.date = apodLongDate(todayISO());
  }

  if ($('load-date-btn')) {
    $('load-date-btn').addEventListener('click', () => {
      const date = input && input.value ? input.value : todayISO();
      if (wrapper) wrapper.dataset.date = apodLongDate(date);
      loadApod(date);
    });
  }

  if (input) {
    input.addEventListener('change', () => {
      if (wrapper && input.value) wrapper.dataset.date = apodLongDate(input.value);
    });
  }

  if ($('today-apod-btn')) {
    $('today-apod-btn').addEventListener('click', () => {
      const today = todayISO();
      if (input) input.value = today;
      if (wrapper) wrapper.dataset.date = apodLongDate(today);
      loadApod(); // no date parameter = NASA's latest picture
    });
  }

  resetApodPlaceholders();
  loadApod();
}

/* ==========================================================================
   3) Launches — The Space Devs, Launch Library 2
   --------------------------------------------------------------------------
   GET https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=10&mode=detailed
   The answer is { count, results: [...] }. Each launch carries:
     name, net (UTC date-time), status.abbrev, launch_service_provider.name,
     rocket.configuration.full_name, pad.name, pad.location.name,
     mission.description, image.image_url, info_urls[0].url
   ========================================================================== */

const STATUS_BADGE = {
  Go: 'bg-green-500/90 text-white',
  Success: 'bg-green-500/90 text-white',
  TBC: 'bg-yellow-500/90 text-white',
  TBD: 'bg-blue-500/90 text-white',
  'In Flight': 'bg-blue-500/90 text-white',
  Failure: 'bg-red-500/90 text-white',
};

function statusBadge(status, large = false) {
  const label = status && status.abbrev ? status.abbrev : 'TBD';
  const classes = STATUS_BADGE[label] || 'bg-slate-600/90 text-white';
  const size = large
    ? 'px-4 py-1.5 rounded-full text-sm'
    : 'px-3 py-1 rounded-full text-xs';
  return `<span class="${size} ${classes} backdrop-blur-sm font-semibold">${esc(
    label
  )}</span>`;
}

function launchLink(launch) {
  const info = (launch.info_urls || [])[0];
  if (info && info.url) return info.url;
  return `https://thespacedevs.com/ll2/${encodeURIComponent(launch.slug || launch.id)}`;
}

function daysUntil(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(diff)) return '—';
  return Math.max(0, Math.ceil(diff / 86400000));
}

/** The big number in the featured card. */
function launchCountdown(launch) {
  const net = new Date(launch.net).getTime();
  if (Number.isNaN(net) || net <= Date.now()) return '—';
  return String(daysUntil(launch.net));
}

function launchCountdownLabel(launch) {
  const net = new Date(launch.net).getTime();
  return !Number.isNaN(net) && net <= Date.now() ? 'Launch window open' : 'Days Until Launch';
}

function renderFeaturedLaunch(launch) {
  const box = $('featured-launch');
  if (!box) return;

  const provider = launch.launch_service_provider ? launch.launch_service_provider.name : '—';
  const rocket =
    launch.rocket && launch.rocket.configuration
      ? launch.rocket.configuration.full_name
      : '—';
  const pad = launch.pad || {};
  const location = pad.location ? pad.location.name : '—';
  const country =
    pad.location && pad.location.country ? pad.location.country.name : '—';
  const description =
    launch.mission && launch.mission.description
      ? launch.mission.description
      : 'No mission description published yet.';
  const image =
    launch.image && launch.image.image_url ? launch.image.image_url : null;

  box.innerHTML = `
    <div class="relative bg-slate-800/30 border border-slate-700 rounded-3xl overflow-hidden group hover:border-blue-500/50 transition-all">
      <div class="absolute inset-0 bg-linear-to-r from-blue-500/10 via-purple-500/10 to-pink-500/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
      <div class="relative grid grid-cols-1 lg:grid-cols-2 gap-6 p-8">
        <div class="flex flex-col justify-between">
          <div>
            <div class="flex items-center gap-3 mb-4">
              <span class="px-4 py-1.5 bg-blue-500/20 text-blue-400 rounded-full text-sm font-semibold flex items-center gap-2">
                <i class="fas fa-star"></i> Featured Launch
              </span>
              ${statusBadge(launch.status, true)}
            </div>
            <h3 class="text-3xl font-bold mb-3 leading-tight">${esc(launch.name)}</h3>
            <div class="flex flex-col xl:flex-row xl:items-center gap-4 mb-6 text-slate-400">
              <div class="flex items-center gap-2"><i class="fas fa-building"></i><span>${esc(provider)}</span></div>
              <div class="flex items-center gap-2"><i class="fas fa-rocket"></i><span>${esc(rocket)}</span></div>
            </div>
            <div class="inline-flex items-center gap-3 px-6 py-3 bg-linear-to-r from-blue-500/20 to-purple-500/20 rounded-xl mb-6">
              <i class="fas fa-clock text-2xl text-blue-400"></i>
              <div>
                <p class="text-2xl font-bold text-blue-400">${launchCountdown(launch)}</p>
                <p class="text-xs text-slate-400">${launchCountdownLabel(launch)}</p>
              </div>
            </div>
            <div class="grid xl:grid-cols-2 gap-4 mb-6">
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-calendar"></i> Launch Date</p>
                <p class="font-semibold">${esc(formatDate(launch.net))}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-clock"></i> Launch Time</p>
                <p class="font-semibold">${esc(formatDate(launch.net, true).split('· ')[1] || 'TBD')}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-map-marker-alt"></i> Location</p>
                <p class="font-semibold text-sm">${esc(pad.name || '—')}</p>
              </div>
              <div class="bg-slate-900/50 rounded-xl p-4">
                <p class="text-xs text-slate-400 mb-1 flex items-center gap-2"><i class="fas fa-globe"></i> Country</p>
                <p class="font-semibold">${esc(country)}</p>
              </div>
            </div>
            <p class="text-slate-300 leading-relaxed mb-6 line-clamp-4">${esc(description)}</p>
          </div>
          <div class="flex flex-col md:flex-row gap-3">
            <button id="featured-details" data-launch-url="${esc(launchLink(launch))}"
              class="featured-details flex-1 self-start md:self-center px-6 py-3 bg-blue-500 rounded-xl hover:bg-blue-600 transition-colors font-semibold flex items-center justify-center gap-2">
              <i class="fas fa-info-circle"></i> View Full Details
            </button>
            <div class="icons self-end md:self-center flex gap-3">
              <button class="px-4 py-3 bg-slate-700 rounded-xl hover:bg-slate-600 transition-colors"><i class="far fa-heart"></i></button>
              <button class="px-4 py-3 bg-slate-700 rounded-xl hover:bg-slate-600 transition-colors"><i class="fas fa-bell"></i></button>
            </div>
          </div>
        </div>
        <div class="relative">
          <div class="relative h-full min-h-[400px] rounded-2xl overflow-hidden bg-slate-900/50">
            ${
              image
                ? `<img src="${esc(image)}" alt="${esc(launch.name)}" class="w-full h-full object-cover min-h-[400px]" loading="lazy" />`
                : `<div class="flex items-center justify-center h-full min-h-[400px] bg-slate-800"><i class="fas fa-rocket text-9xl text-slate-700/50"></i></div>`
            }
            <div class="absolute inset-0 bg-linear-to-t from-slate-900 via-transparent to-transparent"></div>
          </div>
        </div>
      </div>
    </div>`;

  box.querySelectorAll('.featured-details').forEach((btn) => {
    btn.addEventListener('click', () =>
      window.open(btn.dataset.launchUrl, '_blank', 'noopener')
    );
  });
}

function renderLaunchCard(launch) {
  const provider = launch.launch_service_provider ? launch.launch_service_provider.name : '—';
  const rocket =
    launch.rocket && launch.rocket.configuration
      ? launch.rocket.configuration.full_name
      : '—';
  const pad = launch.pad || {};
  const image = launch.image && launch.image.image_url ? launch.image.image_url : null;

  return `
    <div class="launch-card bg-slate-800/50 border border-slate-700 rounded-2xl overflow-hidden hover:border-blue-500/30 transition-all group cursor-pointer"
         data-launch-url="${esc(launchLink(launch))}">
      <div class="relative h-48 bg-slate-900/50 flex items-center justify-center overflow-hidden">
        ${
          image
            ? `<img src="${esc(image)}" alt="${esc(launch.name)}" class="w-full h-full object-cover" loading="lazy" />`
            : `<i class="fas fa-rocket text-5xl text-slate-700"></i>`
        }
        <div class="absolute top-3 right-3">${statusBadge(launch.status)}</div>
      </div>
      <div class="p-5">
        <div class="mb-3">
          <h4 class="font-bold text-lg mb-2 line-clamp-2 group-hover:text-blue-400 transition-colors">${esc(
            launch.name
          )}</h4>
          <p class="text-sm text-slate-400 flex items-center gap-2"><i class="fas fa-building text-xs"></i> ${esc(
            provider
          )}</p>
        </div>
        <div class="space-y-2 mb-4">
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-calendar text-slate-500 w-4"></i><span class="text-slate-300">${esc(
            formatDate(launch.net)
          )}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-clock text-slate-500 w-4"></i><span class="text-slate-300">${esc(
            formatDate(launch.net, true).split('· ')[1] || 'TBD'
          )}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-rocket text-slate-500 w-4"></i><span class="text-slate-300">${esc(
            rocket
          )}</span></div>
          <div class="flex items-center gap-2 text-sm"><i class="fas fa-map-marker-alt text-slate-500 w-4"></i><span class="text-slate-300 line-clamp-1">${esc(
            pad.name || '—'
          )}</span></div>
        </div>
        <div class="flex items-center gap-2 pt-4 border-t border-slate-700">
          <button class="launch-details flex-1 px-4 py-2 bg-slate-700 rounded-lg hover:bg-slate-600 transition-colors text-sm font-semibold">Details</button>
          <button class="px-3 py-2 bg-slate-700 rounded-lg hover:bg-slate-600 transition-colors"><i class="far fa-heart"></i></button>
        </div>
      </div>
    </div>`;
}

function renderLaunches(launches) {
  const grid = $('launches-grid');

  // SpaceDevs keeps a launch in "upcoming" for a while after lift-off, so the
  // featured card takes the first one that has not happened yet.
  const now = Date.now();
  const featured =
    launches.find((l) => new Date(l.net).getTime() > now) || launches[0];
  const rest = launches.filter((l) => l !== featured);

  if (featured) renderFeaturedLaunch(featured);

  if (grid) {
    grid.innerHTML = rest.map(renderLaunchCard).join('');
    grid.querySelectorAll('.launch-card').forEach((card) => {
      const open = () => window.open(card.dataset.launchUrl, '_blank', 'noopener');
      card.addEventListener('click', open);
      const btn = card.querySelector('.launch-details');
      if (btn) {
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          open();
        });
      }
    });
  }

  const label = `${launches.length} Launches`;
  if ($('launches-count')) $('launches-count').textContent = label;
  if ($('launches-count-mobile')) $('launches-count-mobile').textContent = String(launches.length);
}

async function loadLaunches() {
  const section = $('launches');
  clearErrors(section);
  const grid = $('launches-grid');
  const featured = $('featured-launch');
  if (featured) {
    featured.innerHTML = `<div class="flex items-center justify-center py-16 text-slate-400 bg-slate-800/30 border border-slate-700 rounded-3xl">
      <i class="fas fa-spinner fa-spin mr-3"></i> Loading the next launch…</div>`;
  }
  if (grid) {
    grid.innerHTML = `<div class="col-span-full flex items-center justify-center py-12 text-slate-400">
      <i class="fas fa-spinner fa-spin mr-3"></i> Loading upcoming launches…</div>`;
  }

  const url = new URL(CONFIG.LAUNCHES_URL);
  url.searchParams.set('limit', CONFIG.LAUNCH_LIMIT);
  url.searchParams.set('mode', 'detailed');

  try {
    const data = await fetchJson(url);
    const launches = (data.results || []).filter((l) => l && l.net);
    if (!launches.length) throw new Error('SpaceDevs returned no upcoming launches.');
    renderLaunches(launches);
  } catch (err) {
    if (grid) grid.innerHTML = '';
    if (featured) featured.innerHTML = '';
    const message =
      err.message === 'HTTP 429'
        ? 'The launches API allows 15 requests per hour and the limit is used up. Wait a bit, then press Retry.'
        : `Could not load launches: ${err.message}`;
    showError(section.querySelector('.max-w-7xl'), message, loadLaunches);
  }
}

/* ==========================================================================
   4) Planets — Solar System OpenData
   --------------------------------------------------------------------------
   GET https://solar-system-opendata-proxy.vercel.app/api/planets
   The answer is { bodies: [...] } with one object per planet:
     id (French: mercure/terre/saturne...), englishName, semimajorAxis (km),
     meanRadius (km), mass { massValue, massExponent }, vol { volValue, volExponent },
     density (g/cm³), gravity (m/s²), sideralOrbit (days), sideralRotation (hours),
     axialTilt (°), avgTemp (K), escape (m/s), eccentricity, inclination (°),
     perihelion / aphelion (km), moons [{ moon, rel }], discoveredBy, discoveryDate
   ========================================================================== */

const PLANETS = {
  mercure: { key: 'mercury', order: 1, color: '#eab308', image: 'mercury.png', type: 'Terrestrial' },
  venus: { key: 'venus', order: 2, color: '#f97316', image: 'venus.png', type: 'Terrestrial' },
  terre: { key: 'earth', order: 3, color: '#3b82f6', image: 'earth.png', type: 'Terrestrial' },
  mars: { key: 'mars', order: 4, color: '#ef4444', image: 'mars.png', type: 'Terrestrial' },
  jupiter: { key: 'jupiter', order: 5, color: '#fb923c', image: 'jupiter.png', type: 'Gas Giant' },
  saturne: { key: 'saturn', order: 6, color: '#facc15', image: 'saturn.png', type: 'Gas Giant' },
  uranus: { key: 'uranus', order: 7, color: '#06b6d4', image: 'uranus.png', type: 'Ice Giant' },
  neptune: { key: 'neptune', order: 8, color: '#2563eb', image: 'neptune.png', type: 'Ice Giant' },
};

const TYPE_BADGE = {
  Terrestrial: 'bg-orange-500/50 text-orange-200',
  'Gas Giant': 'bg-yellow-500/50 text-yellow-200',
  'Ice Giant': 'bg-blue-500/50 text-blue-200',
};

const state = { planets: [], selected: 'earth' };

/** Turn one API body into the flat object the page uses. */
function normalizePlanet(body) {
  const meta = PLANETS[body.id];
  if (!meta) return null;

  const mass = body.mass
    ? body.mass.massValue * Math.pow(10, body.mass.massExponent)
    : null;
  const volume = body.vol
    ? body.vol.volValue * Math.pow(10, body.vol.volExponent)
    : null;

  return {
    key: meta.key,
    order: meta.order,
    name: body.englishName || body.name,
    color: meta.color,
    image: meta.image,
    type: meta.type,
    au: body.semimajorAxis ? body.semimajorAxis / CONFIG.AU_IN_KM : null,
    distanceKm: body.semimajorAxis,
    radiusKm: body.meanRadius,
    diameterKm: body.meanRadius ? body.meanRadius * 2 : null,
    massKg: mass,
    earthMasses: mass ? mass / CONFIG.EARTH_MASS_KG : null,
    volumeKm3: volume,
    density: body.density,
    gravity: body.gravity,
    orbitDays: body.sideralOrbit,
    rotationHours: body.sideralRotation,
    axialTilt: body.axialTilt,
    avgTempK: body.avgTemp,
    escapeMs: body.escape,
    eccentricity: body.eccentricity,
    inclination: body.inclination,
    perihelionKm: body.perihelion,
    aphelionKm: body.aphelion,
    moons: Array.isArray(body.moons) ? body.moons.length : 0,
    discoveredBy: body.discoveredBy,
    discoveryDate: body.discoveryDate,
    apiId: body.id,
  };
}

function orbitText(days) {
  if (days == null) return 'N/A';
  if (days < 1000) return `${num(days, 2)} days`;
  return `${num(days)} days (${num(days / 365.25, 1)} years)`;
}

function rotationText(hours) {
  if (hours == null) return 'N/A';
  const abs = Math.abs(hours);
  const retrograde = hours < 0 ? ' (retrograde)' : '';
  if (abs < 48) return `${num(abs, 2)} hours${retrograde}`;
  return `${num(abs, 1)} hours (${num(abs / 24, 1)} days)${retrograde}`;
}

function tempText(kelvin) {
  if (!kelvin) return 'N/A';
  return `${num(kelvin)} K (${num(kelvin - 273.15, 0)} °C)`;
}

function describePlanet(p) {
  const parts = [];
  parts.push(
    `${p.name} is the ${ordinal(p.order)} planet from the Sun, orbiting at ${num(
      p.au,
      2
    )} AU (${millionKm(p.distanceKm)}) from it.`
  );
  if (p.radiusKm) parts.push(`Its mean radius is ${num(p.radiusKm, 0)} km.`);
  if (p.orbitDays) parts.push(`One trip around the Sun takes ${orbitText(p.orbitDays)}.`);
  parts.push(
    `It has ${p.moons} ${p.moons === 1 ? 'confirmed moon' : 'confirmed moons'}, an average temperature of ${tempText(
      p.avgTempK
    )}, and surface gravity of ${num(p.gravity, 2)} m/s².`
  );
  return parts.join(' ');
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function planetFacts(p) {
  const facts = [];
  if (p.moons != null) {
    facts.push(`${p.moons} ${p.moons === 1 ? 'moon' : 'moons'} orbiting the planet`);
  }
  if (p.orbitDays) facts.push(`A year lasts ${orbitText(p.orbitDays)}`);
  if (p.rotationHours) facts.push(`A day lasts ${rotationText(p.rotationHours)}`);
  if (p.avgTempK) facts.push(`Average temperature ${tempText(p.avgTempK)}`);
  if (p.earthMasses) facts.push(`Mass is ${num(p.earthMasses, 3)}× Earth's`);
  return facts.slice(0, 4);
}

function renderPlanetGrid(planets) {
  const grid = $('planets-grid');
  if (!grid) return;

  grid.innerHTML = planets
    .map(
      (p) => `
      <div class="planet-card bg-slate-800/50 border border-slate-700 rounded-2xl p-4 transition-all cursor-pointer group"
           data-planet-id="${p.key}" style="--planet-color: ${p.color}">
        <div class="relative mb-3 h-24 flex items-center justify-center">
          <img class="w-20 h-20 object-contain group-hover:scale-110 transition-transform"
               src="./assets/images/${p.image}" alt="${esc(p.name)}" />
        </div>
        <h4 class="font-semibold text-center text-sm">${esc(p.name)}</h4>
        <p class="text-xs text-slate-400 text-center">${num(p.au, 2)} AU</p>
      </div>`
    )
    .join('');

  grid.querySelectorAll('.planet-card').forEach((card) => {
    const planet = planets.find((p) => p.key === card.dataset.planetId);
    const paint = () => {
      const isActive = card.dataset.active === 'true';
      card.style.borderColor = isActive || card.matches(':hover')
        ? `${planet.color}80`
        : '#334155';
    };
    card.addEventListener('click', () => selectPlanet(card.dataset.planetId));
    card.addEventListener('mouseenter', paint);
    card.addEventListener('mouseleave', paint);
  });
}

function renderPlanetDetail(p) {
  if (!p) return;

  const set = (id, value) => {
    const node = $(id);
    if (node) node.textContent = value;
  };

  const image = $('planet-detail-image');
  if (image) {
    image.src = `./assets/images/${p.image}`;
    image.alt = `${p.name} planet render`;
  }

  set('planet-detail-name', p.name);
  set('planet-detail-description', describePlanet(p));
  set('planet-distance', `${num(p.au, 2)} AU (${millionKm(p.distanceKm)})`);
  set('planet-radius', `${num(p.radiusKm, 0)} km`);
  set('planet-mass', p.massKg ? `${sci(p.massKg)} kg` : 'N/A');
  set('planet-density', p.density ? `${num(p.density, 2)} g/cm³` : 'N/A');
  set('planet-orbital-period', orbitText(p.orbitDays));
  set('planet-rotation', rotationText(p.rotationHours));
  set('planet-moons', num(p.moons));
  set('planet-gravity', p.gravity ? `${num(p.gravity, 2)} m/s²` : 'N/A');

  set(
    'planet-discoverer',
    p.discoveredBy ? p.discoveredBy : 'Known since antiquity'
  );
  set(
    'planet-discovery-date',
    p.discoveryDate ? p.discoveryDate : 'Ancient'
  );
  set('planet-body-type', p.type);
  set('planet-volume', p.volumeKm3 ? `${sci(p.volumeKm3)} km³` : 'N/A');

  set('planet-perihelion', millionKm(p.perihelionKm));
  set('planet-aphelion', millionKm(p.aphelionKm));
  set('planet-eccentricity', p.eccentricity != null ? num(p.eccentricity, 4) : 'N/A');
  set('planet-inclination', p.inclination != null ? `${num(p.inclination, 2)}°` : 'N/A');
  set('planet-axial-tilt', p.axialTilt != null ? `${num(p.axialTilt, 2)}°` : 'N/A');
  set('planet-temp', tempText(p.avgTempK));
  set(
    'planet-escape',
    p.escapeMs ? `${num(p.escapeMs / 1000, 2)} km/s` : 'N/A'
  );

  const facts = $('planet-facts');
  if (facts) {
    facts.innerHTML = planetFacts(p)
      .map(
        (fact) => `<li class="flex items-start">
          <i class="fas fa-check text-green-400 mt-1 mr-2"></i>
          <span class="text-slate-300">${esc(fact)}</span>
        </li>`
      )
      .join('');
  }

  const learn = $('planet-learn-more');
  if (learn) {
    learn.onclick = () =>
      window.open(
        `https://en.wikipedia.org/wiki/${encodeURIComponent(p.name)}`,
        '_blank',
        'noopener'
      );
  }
}

function renderComparisonTable(planets) {
  const tbody = $('planet-comparison-tbody');
  if (!tbody) return;

  const cell = 'px-4 md:px-6 py-3 md:py-4 text-slate-300 text-sm md:text-base whitespace-nowrap';

  tbody.innerHTML = planets
    .map(
      (p) => `
      <tr class="hover:bg-slate-800/30 transition-colors">
        <td class="px-4 md:px-6 py-3 md:py-4 sticky left-0 bg-slate-800 z-10">
          <div class="flex items-center space-x-2 md:space-x-3">
            <div class="w-6 h-6 md:w-8 md:h-8 rounded-full flex-shrink-0" style="background-color: ${p.color}"></div>
            <span class="font-semibold text-sm md:text-base whitespace-nowrap">${esc(p.name)}</span>
          </div>
        </td>
        <td class="${cell}">${num(p.au, 2)}</td>
        <td class="${cell}">${num(p.diameterKm, 0)}</td>
        <td class="${cell}">${p.earthMasses ? num(p.earthMasses, 3) : 'N/A'}</td>
        <td class="${cell}">${p.orbitDays ? (p.orbitDays < 1000 ? `${num(p.orbitDays, 0)} days` : `${num(p.orbitDays / 365.25, 1)} years`) : 'N/A'}</td>
        <td class="${cell}">${num(p.moons)}</td>
        <td class="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap">
          <span class="px-2 py-1 rounded text-xs ${TYPE_BADGE[p.type]}">${esc(p.type)}</span>
        </td>
      </tr>`
    )
    .join('');
}

function selectPlanet(key) {
  state.selected = key;
  const planet = state.planets.find((p) => p.key === key);
  if (!planet) return;

  document.querySelectorAll('.planet-card').forEach((card) => {
    const active = card.dataset.planetId === key;
    card.dataset.active = String(active);
    const color = active ? planet.color : '#334155';
    card.style.borderColor = active ? `${color}80` : color;
  });

  renderPlanetDetail(planet);
}

function renderPlanets(bodies) {
  const planets = bodies
    .map(normalizePlanet)
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);

  if (!planets.length) throw new Error('No planets in the response.');
  state.planets = planets;

  renderPlanetGrid(planets);
  renderComparisonTable(planets);

  if ($('planets-count')) $('planets-count').textContent = String(planets.length);
  if ($('planets-count-mobile')) {
    $('planets-count-mobile').textContent = String(planets.length);
  }

  const initial =
    planets.find((p) => p.key === state.selected) || planets[0];
  selectPlanet(initial.key);
}

async function loadPlanets() {
  const section = $('planets');
  clearErrors(section);

  try {
    const data = await fetchJson(CONFIG.PLANETS_URL);
    const bodies = Array.isArray(data) ? data : data.bodies || [];
    renderPlanets(bodies);
  } catch (err) {
    const message =
      err.message === 'HTTP 429'
        ? 'The planet API is rate limited right now. Wait a moment, then press Retry.'
        : `Could not load the planets: ${err.message}`;
    showError(section.querySelector('.max-w-7xl'), message, loadPlanets);
  }
}

/* ==========================================================================
   Start everything
   ========================================================================== */

function init() {
  initNavigation();
  initApod();
  loadLaunches();
  loadPlanets();
}

document.addEventListener('DOMContentLoaded', init);
