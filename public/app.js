const API_KEY = "dcf600c148af4947adfede6a187610ab";
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const DEFAULT_CITY = "Vijayawada";
const RECENT_KEY = "weather_recent_cities";

let currentUnit = "metric";
let lastQuery = null;
let tempChart = null;
let debounceTimer = null;

// DOM Elements
const searchForm = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const suggestionsList = document.getElementById("suggestions-list");
const recentContainer = document.getElementById("recent-searches");
const geoBtn = document.getElementById("geo-btn");
const unitToggle = document.getElementById("unit-toggle");
const statusMsg = document.getElementById("status-msg");
const cacheBadge = document.getElementById("cache-badge");
const skeletonLoader = document.getElementById("skeleton-loader");
const weatherContent = document.getElementById("weather-content");

const AQI_LABELS = {
  1: { text: "Good", desc: "Clean air" },
  2: { text: "Fair", desc: "Acceptable" },
  3: { text: "Moderate", desc: "Sensitive groups take care" },
  4: { text: "Poor", desc: "Unhealthy air" },
  5: { text: "Very Poor", desc: "Avoid outdoor exertion" },
};

// Cache Helpers
function getCache(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (Date.now() - parsed.timestamp > CACHE_TTL) {
    localStorage.removeItem(key);
    return null;
  }
  return parsed.data;
}

function setCache(key, data) {
  localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), data }));
}

function buildCacheKey(query, unit) {
  if (query.type === "city") {
    return `weather_pro_${query.value.toLowerCase()}_${unit}`;
  }
  return `weather_pro_${query.lat.toFixed(2)}_${query.lon.toFixed(2)}_${unit}`;
}

// Recent Searches Helpers
function getRecentCities() {
  return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
}

function saveRecentCity(cityName) {
  let list = getRecentCities().filter((c) => c.toLowerCase() !== cityName.toLowerCase());
  list.unshift(cityName);
  list = list.slice(0, 5);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  renderRecentCities();
}

function renderRecentCities() {
  const list = getRecentCities();
  if (!list.length) {
    recentContainer.classList.add("hidden");
    return;
  }
  recentContainer.innerHTML = list
    .map((city) => `<button type="button" class="chip" data-city="${city}">${city}</button>`)
    .join("");
  recentContainer.classList.remove("hidden");
}

// Format city's local time using API timezone offset (in seconds)
function formatCityTime(unixSeconds, timezoneOffset) {
  const date = new Date((unixSeconds + timezoneOffset) * 1000);
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  });
}

// Dynamic Background
function updateBackground(weatherMain, iconCode) {
  const isNight = iconCode.endsWith("n");
  const condition = weatherMain.toLowerCase();
  document.body.className = "";

  if (condition === "clear") {
    document.body.classList.add(isNight ? "weather-clear-night" : "weather-clear-day");
  } else if (condition === "clouds") {
    document.body.classList.add("weather-clouds");
  } else if (condition === "rain" || condition === "drizzle") {
    document.body.classList.add("weather-rain");
  } else if (condition === "thunderstorm") {
    document.body.classList.add("weather-thunderstorm");
  } else if (condition === "snow") {
    document.body.classList.add("weather-snow");
  } else {
    document.body.classList.add("weather-mist");
  }
}

// Loading UI State
function showLoading() {
  statusMsg.textContent = "";
  cacheBadge.classList.add("hidden");
  weatherContent.classList.add("hidden");
  skeletonLoader.classList.remove("hidden");
}

// Main Weather Fetch (Current + 5-Day + AQI)
async function fetchWeather(query) {
  lastQuery = query;
  suggestionsList.classList.add("hidden");

  const cacheKey = buildCacheKey(query, currentUnit);
  const cached = getCache(cacheKey);

  if (cached) {
    skeletonLoader.classList.add("hidden");
    statusMsg.textContent = "";
    cacheBadge.classList.remove("hidden");
    renderWeather(cached.current, cached.forecast, cached.aqi);
    return;
  }

  showLoading();
  const param =
    query.type === "city"
      ? `q=${encodeURIComponent(query.value)}`
      : `lat=${query.lat}&lon=${query.lon}`;

  const currentUrl = `https://api.openweathermap.org/data/2.5/weather?${param}&units=${currentUnit}&appid=${API_KEY}`;
  const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?${param}&units=${currentUnit}&appid=${API_KEY}`;

  try {
    const [currentRes, forecastRes] = await Promise.all([
      fetch(currentUrl),
      fetch(forecastUrl),
    ]);

    if (!currentRes.ok || !forecastRes.ok) {
      throw new Error("City not found or API key inactive.");
    }

    const [current, forecast] = await Promise.all([
      currentRes.json(),
      forecastRes.json(),
    ]);

    // Fetch AQI using coordinates from current weather
    let aqi = null;
    try {
      const aqiRes = await fetch(
        `https://api.openweathermap.org/data/2.5/air_pollution?lat=${current.coord.lat}&lon=${current.coord.lon}&appid=${API_KEY}`
      );
      if (aqiRes.ok) aqi = await aqiRes.json();
    } catch {
      aqi = null;
    }

    setCache(cacheKey, { current, forecast, aqi });
    saveRecentCity(current.name);
    skeletonLoader.classList.add("hidden");
    cacheBadge.classList.add("hidden");
    renderWeather(current, forecast, aqi);
  } catch (err) {
    skeletonLoader.classList.add("hidden");
    weatherContent.classList.add("hidden");
    statusMsg.textContent = err.message;
  }
}

// Render 24-Hour Temperature Chart
function renderChart(hourly, tempUnit) {
  const ctx = document.getElementById("temp-chart").getContext("2d");
  const labels = hourly.map((item) =>
    new Date(item.dt * 1000).toLocaleTimeString(undefined, { hour: "numeric", hour12: true })
  );
  const temps = hourly.map((item) => Math.round(item.main.temp));

  if (tempChart) tempChart.destroy();

  tempChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: `Temp (${tempUnit})`,
          data: temps,
          borderColor: "#38bdf8",
          backgroundColor: "rgba(56, 189, 248, 0.18)",
          borderWidth: 2.5,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#f8fafc",
          pointRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: "#e2e8f0" },
          grid: { color: "rgba(255,255,255,0.08)" },
        },
        y: {
          ticks: {
            color: "#e2e8f0",
            callback: (val) => `${val}${tempUnit}`,
          },
          grid: { color: "rgba(255,255,255,0.08)" },
        },
      },
    },
  });
}

// Render Full Dashboard
function renderWeather(current, forecast, aqi) {
  const tempUnit = currentUnit === "metric" ? "°C" : "°F";
  const windUnit = currentUnit === "metric" ? "m/s" : "mph";
  const visValue =
    currentUnit === "metric"
      ? `${(current.visibility / 1000).toFixed(1)} km`
      : `${(current.visibility / 1609.34).toFixed(1)} mi`;

  document.getElementById("city-name").textContent = `${current.name}, ${current.sys.country}`;
  document.getElementById("weather-desc").textContent = current.weather[0].description;
  document.getElementById("weather-icon").src = `https://openweathermap.org/img/wn/${current.weather[0].icon}@2x.png`;
  document.getElementById("temperature").textContent = `${Math.round(current.main.temp)}${tempUnit}`;
  document.getElementById("feels-like").textContent = `${Math.round(current.main.feels_like)}${tempUnit}`;
  document.getElementById("humidity").textContent = `${current.main.humidity}%`;
  document.getElementById("wind-speed").textContent = `${current.wind.speed} ${windUnit}`;
  document.getElementById("pressure").textContent = `${current.main.pressure} hPa`;
  document.getElementById("visibility").textContent = visValue;
  document.getElementById("clouds").textContent = `${current.clouds.all}%`;

  updateBackground(current.weather[0].main, current.weather[0].icon);

  // Air Quality Index
  const aqiBadge = document.getElementById("aqi-badge");
  if (aqi && aqi.list && aqi.list.length) {
    const level = aqi.list[0].main.aqi;
    const info = AQI_LABELS[level] || AQI_LABELS[1];
    const comp = aqi.list[0].components;

    aqiBadge.textContent = `AQI: ${info.text}`;
    aqiBadge.className = `aqi-badge aqi-${level}`;
    document.getElementById("aqi-status").textContent = info.text;
    document.getElementById("aqi-sub").textContent = info.desc;
    document.getElementById("pm25").textContent = `${comp.pm2_5.toFixed(1)} µg/m³`;
    document.getElementById("pm10").textContent = `${comp.pm10.toFixed(1)} µg/m³`;
  } else {
    aqiBadge.classList.add("hidden");
    document.getElementById("aqi-status").textContent = "N/A";
    document.getElementById("aqi-sub").textContent = "";
    document.getElementById("pm25").textContent = "--";
    document.getElementById("pm10").textContent = "--";
  }

  // Sunrise, Sunset & Daylight Bar
  const { sunrise, sunset } = current.sys;
  const tz = current.timezone;
  document.getElementById("sunrise").textContent = formatCityTime(sunrise, tz);
  document.getElementById("sunset").textContent = formatCityTime(sunset, tz);

  const now = current.dt;
  const totalDay = sunset - sunrise;
  const pct = Math.max(0, Math.min(100, ((now - sunrise) / totalDay) * 100));
  document.getElementById("daylight-fill").style.width = `${pct.toFixed(0)}%`;
  document.getElementById("daylight-label").textContent =
    now >= sunset
      ? "Nighttime — sun has set"
      : now <= sunrise
      ? "Before sunrise"
      : `${Math.round(pct)}% of daylight elapsed`;

  // Hourly Forecast + Chart (next 24 hours)
  const hourly = forecast.list.slice(0, 8);
  renderChart(hourly, tempUnit);

  document.getElementById("hourly-strip").innerHTML = hourly
    .map((item) => {
      const time = new Date(item.dt * 1000).toLocaleTimeString(undefined, {
        hour: "numeric",
        hour12: true,
      });
      const rainChance = Math.round((item.pop || 0) * 100);
      return `
        <div class="hourly-card">
          <div class="hourly-time">${time}</div>
          <img src="https://openweathermap.org/img/wn/${item.weather[0].icon}@2x.png" alt="${item.weather[0].description}" />
          <div class="hourly-temp">${Math.round(item.main.temp)}${tempUnit}</div>
          <div class="pop">${rainChance}% rain</div>
        </div>
      `;
    })
    .join("");

  // 5-Day Forecast
  const daily = forecast.list.filter((item) => item.dt_txt.includes("12:00:00")).slice(0, 5);
  document.getElementById("forecast-grid").innerHTML = daily
    .map((day) => {
      const date = new Date(day.dt * 1000).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
      const rainChance = Math.round((day.pop || 0) * 100);
      return `
        <div class="forecast-card">
          <div><strong>${date}</strong></div>
          <img src="https://openweathermap.org/img/wn/${day.weather[0].icon}@2x.png" alt="${day.weather[0].description}" />
          <div><strong>${Math.round(day.main.temp)}${tempUnit}</strong></div>
          <div class="desc" style="font-size: 0.85rem;">${day.weather[0].description}</div>
          <div class="pop">${rainChance}% rain</div>
        </div>
      `;
    })
    .join("");

  weatherContent.classList.remove("hidden");
}

// Autocomplete Suggestions (Geocoding API)
cityInput.addEventListener("input", () => {
  clearTimeout(debounceTimer);
  const query = cityInput.value.trim();
  if (query.length < 2) {
    suggestionsList.classList.add("hidden");
    return;
  }

  debounceTimer = setTimeout(async () => {
    try {
      const res = await fetch(
        `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(query)}&limit=5&appid=${API_KEY}`
      );
      if (!res.ok) return;
      const results = await res.json();
      if (!results.length) {
        suggestionsList.classList.add("hidden");
        return;
      }

      suggestionsList.innerHTML = results
        .map(
          (place) =>
            `<li data-lat="${place.lat}" data-lon="${place.lon}" data-name="${place.name}">${place.name}${
              place.state ? `, ${place.state}` : ""
            }, ${place.country}</li>`
        )
        .join("");
      suggestionsList.classList.remove("hidden");
    } catch {
      suggestionsList.classList.add("hidden");
    }
  }, 300);
});

suggestionsList.addEventListener("click", (e) => {
  if (e.target.tagName !== "LI") return;
  const lat = parseFloat(e.target.dataset.lat);
  const lon = parseFloat(e.target.dataset.lon);
  cityInput.value = e.target.dataset.name;
  suggestionsList.classList.add("hidden");
  fetchWeather({ type: "coords", lat, lon });
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrapper")) {
    suggestionsList.classList.add("hidden");
  }
});

// Recent Cities Click
recentContainer.addEventListener("click", (e) => {
  if (!e.target.classList.contains("chip")) return;
  const city = e.target.dataset.city;
  cityInput.value = city;
  fetchWeather({ type: "city", value: city });
});

// Form Submit
searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const city = cityInput.value.trim();
  if (city) fetchWeather({ type: "city", value: city });
});

// Geolocation Button
geoBtn.addEventListener("click", () => {
  if (!navigator.geolocation) {
    statusMsg.textContent = "Geolocation is not supported by your browser.";
    return;
  }
  showLoading();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      fetchWeather({
        type: "coords",
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      });
    },
    () => {
      skeletonLoader.classList.add("hidden");
      statusMsg.textContent = "Location access denied. Search by city instead.";
    }
  );
});

// Unit Toggle
unitToggle.addEventListener("click", () => {
  currentUnit = currentUnit === "metric" ? "imperial" : "metric";
  unitToggle.textContent = currentUnit === "metric" ? "°C / °F (Metric)" : "°C / °F (Imperial)";
  if (lastQuery) fetchWeather(lastQuery);
});

// Init on Page Load
renderRecentCities();
fetchWeather({ type: "city", value: DEFAULT_CITY });