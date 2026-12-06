const postList = document.querySelector("#story-grid");
const filterList = document.querySelector("#category-filters");
const searchInput = document.querySelector("#story-search");
const emptyState = document.querySelector("#empty-state");
const articleDialog = document.querySelector("#story-dialog");
const heroArt = document.querySelector("#hero-art");
const themeToggle = document.querySelector("#theme-toggle");
const themeColor = document.querySelector('meta[name="theme-color"]');
const fallbackImage = "https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1200&q=85";
let stories = [];
let selectedCategory = "সব লেখা";

document.querySelector("#current-year").textContent = new Date().getFullYear().toLocaleString("bn-BD");

function applyTheme(theme, persist = false) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  themeToggle.setAttribute("aria-label", isDark ? "লাইট মোড চালু করুন" : "ডার্ক মোড চালু করুন");
  themeToggle.setAttribute("aria-pressed", String(isDark));
  themeColor.content = isDark ? "#111016" : "#f5f2eb";

  if (persist) {
    try {
      localStorage.setItem("site-theme", isDark ? "dark" : "light");
    } catch (error) {
      console.warn("Could not save theme preference", error);
    }
  }
}

applyTheme(document.documentElement.dataset.theme);
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
});

const revealObserver = "IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ? new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.target.isConnected) {
        observer.unobserve(entry.target);
      } else if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12, rootMargin: "0px 0px -36px 0px" })
  : null;

function revealOnScroll(elements) {
  const pending = [...elements];
  pending.forEach((element) => element.classList.add("reveal-on-scroll"));
  if (!revealObserver) {
    pending.forEach((element) => element.classList.add("is-visible"));
    return;
  }

  pending.forEach((element) => revealObserver.observe(element));
}

revealOnScroll(document.querySelectorAll(".stories-section .section-heading, .filter-row, .about-section, .newsletter, .site-footer"));

function formatDate(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value || "";
  return new Intl.DateTimeFormat("bn-BD", { year: "numeric", month: "long", day: "numeric" }).format(date);
}

function safeImage(value) {
  if (typeof value !== "string" || !value.trim()) return fallbackImage;
  try {
    const url = new URL(value.trim(), window.location.origin);
    return ["https:", "http:"].includes(url.protocol) ? url.href : fallbackImage;
  } catch {
    return fallbackImage;
  }
}

function createStoryCard(story, index) {
  const column = document.createElement("div");
  column.className = "story-card-wrap reveal-on-scroll";
  column.style.setProperty("--reveal-delay", `${Math.min(index, 5) * 70}ms`);
  const button = document.createElement("button");
  button.className = "story-card group";
  button.type = "button";
  button.setAttribute("aria-label", `পোস্ট পড়ুন: ${story.title}`);

  const image = document.createElement("span");
  image.className = "card-image";
  image.style.backgroundImage = `url("${safeImage(story.cover)}")`;
  image.setAttribute("aria-hidden", "true");

  const content = document.createElement("span");
  content.className = "card-content";

  const meta = document.createElement("span");
  meta.className = "story-meta";
  const category = document.createElement("span");
  category.className = "story-category";
  category.textContent = story.category || "পোস্ট";
  const separator = document.createElement("span");
  separator.className = "meta-separator";
  separator.textContent = "·";
  const date = document.createElement("time");
  date.dateTime = story.date || "";
  date.textContent = formatDate(story.date);
  meta.append(category, separator, date);

  const title = document.createElement("span");
  title.className = "card-title";
  title.textContent = story.title || "শিরোনামহীন পোস্ট";

  const excerpt = document.createElement("span");
  excerpt.className = "card-excerpt";
  excerpt.textContent = story.excerpt || "";

  const read = document.createElement("span");
  read.className = "card-read";
  read.innerHTML = `পুরো পোস্ট <span aria-hidden="true">↗</span>`;
  content.append(meta, title, excerpt, read);
  button.append(image, content);
  column.append(button);
  button.addEventListener("click", () => openStory(story));
  button.style.setProperty("--card-order", index);
  return column;
}

function renderFilters() {
  const categories = ["সব লেখা", ...new Set(stories.map((story) => story.category).filter(Boolean))];
  filterList.replaceChildren();

  for (const category of categories) {
    const button = document.createElement("button");
    button.className = "filter-button";
    button.type = "button";
    button.textContent = category;
    button.setAttribute("aria-pressed", String(selectedCategory === category));
    button.addEventListener("click", () => {
      selectedCategory = category;
      renderFilters();
      renderStories();
    });
    filterList.append(button);
  }
}

function renderStories() {
  const query = searchInput.value.trim().toLocaleLowerCase("bn");
  const visible = stories.filter((story) => {
    const matchesCategory = selectedCategory === "সব লেখা" || story.category === selectedCategory;
    const haystack = `${story.title || ""} ${story.excerpt || ""} ${story.category || ""}`.toLocaleLowerCase("bn");
    return matchesCategory && (!query || haystack.includes(query));
  });

  postList.querySelectorAll(".reveal-on-scroll").forEach((element) => revealObserver?.unobserve(element));
  postList.replaceChildren(...visible.map(createStoryCard));
  revealOnScroll(postList.querySelectorAll(".reveal-on-scroll"));
  emptyState.hidden = visible.length > 0;
}

function renderMarkdown(markdown) {
  const source = typeof markdown === "string" ? markdown : "";
  if (!window.marked || !window.DOMPurify) {
    const paragraph = document.createElement("p");
    paragraph.textContent = source;
    return paragraph;
  }

  const html = window.marked.parse(source, { breaks: true });
  const safeHtml = window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  const container = document.createElement("div");
  container.innerHTML = safeHtml;
  return container;
}

function openStory(story) {
  const cover = document.querySelector("#dialog-cover");
  cover.style.backgroundImage = `url("${safeImage(story.cover)}")`;
  document.querySelector("#dialog-category").textContent = story.category || "পোস্ট";
  const date = document.querySelector("#dialog-date");
  date.dateTime = story.date || "";
  date.textContent = formatDate(story.date);
  document.querySelector("#dialog-title").textContent = story.title || "";
  document.querySelector("#dialog-excerpt").textContent = story.excerpt || "";
  document.querySelector("#dialog-body").replaceChildren(renderMarkdown(story.body));
  articleDialog.showModal();
}

document.querySelector("#dialog-close").addEventListener("click", () => articleDialog.close());
articleDialog.addEventListener("click", (event) => {
  if (event.target === articleDialog) articleDialog.close();
});
searchInput.addEventListener("input", renderStories);

fetch(`content/posts.json?v=${Date.now()}`, { cache: "no-store" })
  .then((response) => {
    if (!response.ok) throw new Error(`Could not load stories (${response.status})`);
    return response.json();
  })
  .then((data) => {
    stories = Array.isArray(data.posts) ? data.posts.filter((story) => story.published !== false) : [];
    stories.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    if (stories.length > 0) {
      heroArt.style.backgroundImage = `url("${safeImage(stories[0].cover)}")`;
      document.querySelector("#hero-title").textContent = stories[0].title || "ছোট ছোট মুহূর্ত, নতুন নতুন লেখা";
    }
    renderFilters();
    renderStories();
  })
  .catch((error) => {
    console.error(error);
    postList.innerHTML = '<p class="loading-note">লেখাগুলো এখন লোড করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।</p>';
  });
