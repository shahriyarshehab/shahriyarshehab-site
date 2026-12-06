const apiUrl = typeof window.ADMIN_API_URL === "string" ? window.ADMIN_API_URL.replace(/\/+$/, "") : "";
const loginScreen = document.querySelector("#login-screen");
const editorScreen = document.querySelector("#editor-screen");
const loginMessage = document.querySelector("#login-message");
const editorMessage = document.querySelector("#editor-message");
const storyList = document.querySelector("#story-list");
const storyForm = document.querySelector("#story-form");
const titleInput = document.querySelector("#story-title");
const dateInput = document.querySelector("#story-date");
const categoryInput = document.querySelector("#story-category");
const coverInput = document.querySelector("#story-cover");
const photoInput = document.querySelector("#cover-photo");
const uploadPhotoButton = document.querySelector("#upload-photo");
const photoPreview = document.querySelector("#photo-preview");
const photoPreviewImage = document.querySelector("#photo-preview-image");
const photoStatus = document.querySelector("#photo-status");
const excerptInput = document.querySelector("#story-excerpt");
const bodyInput = document.querySelector("#story-body");
const publishedInput = document.querySelector("#story-published");
const preview = document.querySelector("#markdown-preview");
const previewToggle = document.querySelector("#preview-toggle");
const sessionStorageKey = "shahriyar-vlog-admin-session";
let sessionToken = "";
let posts = [];
let contentSha = "";
let activeIndex = -1;
let messageTimer;
let photoPreviewUrl = "";
const maximumPhotoBytes = 5 * 1024 * 1024;
let deletingPost = false;

function showNotice(element, message, isError = true) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
  element.hidden = false;
  if (element === editorMessage) {
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { element.hidden = true; }, 5000);
  }
}

async function apiRequest(path, options = {}) {
  if (!apiUrl) throw new Error("Cloudflare admin API is not configured yet.");
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      ...options.headers,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Admin service returned an invalid response (${response.status}).`);
  }
  if (!response.ok) {
    if (response.status === 401) clearSession();
    const error = new Error(result.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return result;
}

function clearSession() {
  sessionToken = "";
  try {
    window.sessionStorage.removeItem(sessionStorageKey);
  } catch {
    showNotice(loginMessage, "ব্রাউজার সেশন মুছতে পারেনি। নিরাপত্তার জন্য এই ট্যাব বন্ধ করে দিন।");
  }
}

function showPhotoPreview(source, isLocalFile = false) {
  if (photoPreviewUrl) {
    URL.revokeObjectURL(photoPreviewUrl);
    photoPreviewUrl = "";
  }
  if (!source) {
    photoPreview.hidden = true;
    photoPreviewImage.removeAttribute("src");
    return;
  }
  if (isLocalFile) {
    photoPreviewUrl = URL.createObjectURL(source);
    photoPreviewImage.src = photoPreviewUrl;
  } else {
    photoPreviewImage.src = source;
  }
  photoPreview.hidden = false;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (typeof reader.result !== "string") {
        reject(new Error("ছবিটি পড়া যায়নি। আবার চেষ্টা করুন।"));
        return;
      }
      resolve(reader.result);
    }, { once: true });
    reader.addEventListener("error", () => reject(new Error("ছবিটি পড়া যায়নি। আবার চেষ্টা করুন।")), { once: true });
    reader.readAsDataURL(file);
  });
}

function renderPostList() {
  storyList.replaceChildren();
  posts.forEach((post, index) => {
    const item = document.createElement("div");
    item.className = `story-list-item${index === activeIndex ? " is-active" : ""}`;
    const selectButton = document.createElement("button");
    selectButton.className = "story-list-select";
    selectButton.type = "button";
    selectButton.disabled = deletingPost;
    const title = document.createElement("span");
    title.className = "story-list-title";
    title.textContent = post.title || "শিরোনামহীন পোস্ট";
    const meta = document.createElement("span");
    meta.className = "story-list-meta";
    meta.textContent = `${post.category || "পোস্ট"} · ${post.published === false ? "খসড়া" : "প্রকাশিত"}`;
    selectButton.append(title, meta);
    selectButton.addEventListener("click", () => selectPost(index));

    const deleteButton = document.createElement("button");
    deleteButton.className = "story-list-delete";
    deleteButton.type = "button";
    deleteButton.disabled = deletingPost;
    deleteButton.setAttribute("aria-label", `এই পোস্ট মুছুন: ${post.title || "শিরোনামহীন পোস্ট"}`);
    deleteButton.title = "পোস্ট মুছুন";
    deleteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"></path></svg>';
    deleteButton.addEventListener("click", () => deletePost(index));

    item.append(selectButton, deleteButton);
    storyList.append(item);
  });
}

async function deletePost(index) {
  if (deletingPost || !Number.isInteger(index) || index < 0 || index >= posts.length) return;
  const postTitle = posts[index].title || "শিরোনামহীন পোস্ট";
  if (!window.confirm(`“${postTitle}” পোস্টটি মুছে ফেলবেন?`)) return;

  deletingPost = true;
  const controls = [
    document.querySelector("#new-story"),
    storyForm.querySelector(".save-button"),
    document.querySelector("#delete-story"),
    ...storyList.querySelectorAll("button"),
  ];
  controls.forEach((control) => { control.disabled = true; });
  try {
    const nextPosts = posts.filter((_, postIndex) => postIndex !== index);
    const result = await apiRequest("/api/content", {
      method: "PUT",
      body: JSON.stringify({ posts: nextPosts, sha: contentSha }),
    });
    if (typeof result.sha !== "string") throw new Error("The server did not confirm the deletion.");
    posts = nextPosts;
    contentSha = result.sha;
    deletingPost = false;
    if (index === activeIndex) {
      if (posts.length) selectPost(Math.min(index, posts.length - 1));
      else startNewPost();
    } else if (index < activeIndex) {
      selectPost(activeIndex - 1);
    }
    showNotice(editorMessage, "পোস্টটি মুছে ফেলা হয়েছে।", false);
  } catch (error) {
    showNotice(editorMessage, error.message);
  } finally {
    deletingPost = false;
    controls.forEach((control) => { control.disabled = false; });
    renderPostList();
  }
}

function selectPost(index) {
  activeIndex = index;
  const post = posts[index];
  if (!post) return;
  titleInput.value = post.title || "";
  dateInput.value = post.date || "";
  categoryInput.value = post.category || "";
  coverInput.value = post.cover || "";
  photoInput.value = "";
  uploadPhotoButton.disabled = true;
  photoStatus.textContent = "";
  showPhotoPreview(coverInput.value);
  excerptInput.value = post.excerpt || "";
  bodyInput.value = post.body || "";
  publishedInput.checked = post.published !== false;
  document.querySelector("#editor-mode").textContent = "পোস্ট সম্পাদনা";
  document.querySelector("#delete-story").hidden = false;
  bodyInput.hidden = false;
  preview.hidden = true;
  previewToggle.textContent = "প্রিভিউ";
  renderPostList();
}

function startNewPost() {
  activeIndex = -1;
  storyForm.reset();
  photoInput.value = "";
  uploadPhotoButton.disabled = true;
  photoStatus.textContent = "";
  showPhotoPreview("");
  dateInput.value = new Date().toISOString().slice(0, 10);
  publishedInput.checked = true;
  document.querySelector("#editor-mode").textContent = "নতুন পোস্ট";
  document.querySelector("#delete-story").hidden = true;
  bodyInput.hidden = false;
  preview.hidden = true;
  previewToggle.textContent = "প্রিভিউ";
  renderPostList();
  titleInput.focus();
}

function renderMarkdown() {
  preview.textContent = bodyInput.value || "আপনার লেখার প্রিভিউ এখানে দেখা যাবে।";
}

async function openEditor() {
  const result = await apiRequest("/api/content");
  if (!Array.isArray(result.posts) || typeof result.sha !== "string") {
    throw new Error("The content service returned an invalid post list.");
  }
  posts = result.posts;
  contentSha = result.sha;
  loginScreen.hidden = true;
  editorScreen.hidden = false;
  renderPostList();
  if (posts.length) selectPost(0);
  else startNewPost();
}

function formPost() {
  return {
    title: titleInput.value.trim(),
    date: dateInput.value,
    category: categoryInput.value.trim(),
    cover: coverInput.value.trim(),
    excerpt: excerptInput.value.trim(),
    published: publishedInput.checked,
    body: bodyInput.value.trim(),
  };
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  loginMessage.hidden = true;
  try {
    const response = await apiRequest("/api/login", {
      method: "POST",
      body: JSON.stringify({
        username: document.querySelector("#username").value.trim(),
        password: document.querySelector("#password").value,
      }),
    });
    if (typeof response.token !== "string" || !response.token) throw new Error("Sign-in response was incomplete.");
    sessionToken = response.token;
    try {
      window.sessionStorage.setItem(sessionStorageKey, sessionToken);
    } catch {
      throw new Error("এই ব্রাউজারে সেশন সংরক্ষণ করা যায়নি। ব্রাউজারের storage অনুমতি চালু করে আবার সাইন ইন করুন।");
    }
    await openEditor();
  } catch (error) {
    clearSession();
    showNotice(loginMessage, error.message);
  } finally {
    button.disabled = false;
    document.querySelector("#password").value = "";
  }
});

document.querySelector("#new-story").addEventListener("click", startNewPost);

photoInput.addEventListener("change", () => {
  const file = photoInput.files?.[0];
  if (!file) {
    uploadPhotoButton.disabled = true;
    return;
  }
  if (file.size > maximumPhotoBytes) {
    uploadPhotoButton.disabled = true;
    photoStatus.textContent = "ছবির আকার ৫ MB-এর কম হতে হবে।";
    showPhotoPreview(coverInput.value);
    return;
  }
  coverInput.value = "";
  uploadPhotoButton.disabled = false;
  photoStatus.textContent = "প্রিভিউ · আপলোড করুন অথবা পোস্ট সংরক্ষণ করুন";
  showPhotoPreview(file, true);
});

coverInput.addEventListener("input", () => {
  photoInput.value = "";
  uploadPhotoButton.disabled = true;
  photoStatus.textContent = coverInput.value ? "URL প্রিভিউ" : "";
  showPhotoPreview(coverInput.value.trim());
});

async function uploadSelectedPhoto() {
  const file = photoInput.files?.[0];
  if (!file) {
    throw new Error("আগে একটি ছবি বেছে নিন।");
  }
  if (file.size > maximumPhotoBytes) throw new Error("ছবির আকার ৫ MB-এর কম হতে হবে।");
  uploadPhotoButton.disabled = true;
  photoInput.disabled = true;
  photoStatus.textContent = "ছবি আপলোড হচ্ছে...";
  try {
    const data = await readFileAsDataUrl(file);
    const result = await apiRequest("/api/upload", {
      method: "POST",
      body: JSON.stringify({ data }),
    });
    if (typeof result.path !== "string" || !/^\/assets\/uploads\/[\w-]+\.(?:jpg|png|webp|gif)$/.test(result.path)) {
      throw new Error("সার্ভার ছবির ঠিকানা নিশ্চিত করতে পারেনি।");
    }
    coverInput.value = result.path;
    photoInput.value = "";
    photoStatus.textContent = "ছবি GitHub-এ সংরক্ষিত";
    showPhotoPreview(result.path);
  } catch (error) {
    photoStatus.textContent = "আপলোড হয়নি · আবার চেষ্টা করুন";
    throw error;
  } finally {
    photoInput.disabled = false;
    uploadPhotoButton.disabled = !photoInput.files?.length;
  }
}

uploadPhotoButton.addEventListener("click", async () => {
  try {
    await uploadSelectedPhoto();
    showNotice(editorMessage, "ছবিটি GitHub-এ সংরক্ষিত হয়েছে। এখন পোস্টটি সংরক্ষণ করুন।", false);
  } catch (error) {
    showNotice(editorMessage, error.message);
  }
});

document.querySelector("#remove-photo").addEventListener("click", () => {
  coverInput.value = "";
  photoInput.value = "";
  uploadPhotoButton.disabled = true;
  photoStatus.textContent = "";
  showPhotoPreview("");
});

document.querySelector("#logout-button").addEventListener("click", () => {
  clearSession();
  posts = [];
  contentSha = "";
  editorScreen.hidden = true;
  loginScreen.hidden = false;
  document.querySelector("#login-form").reset();
  document.querySelector("#username").focus();
});

storyForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (deletingPost) return;
  const saveButton = storyForm.querySelector(".save-button");
  saveButton.disabled = true;
  document.querySelector("#save-state").textContent = "সংরক্ষণ হচ্ছে...";
  try {
    if (photoInput.files?.length) await uploadSelectedPhoto();
    const post = formPost();
    const nextPosts = [...posts];
    if (activeIndex === -1) nextPosts.unshift(post);
    else nextPosts[activeIndex] = post;

    const result = await apiRequest("/api/content", {
      method: "PUT",
      body: JSON.stringify({ posts: nextPosts, sha: contentSha }),
    });
    if (typeof result.sha !== "string") throw new Error("The server did not confirm the save.");
    posts = nextPosts;
    contentSha = result.sha;
    activeIndex = activeIndex === -1 ? 0 : activeIndex;
    renderPostList();
    document.querySelector("#save-state").textContent = "সংরক্ষিত";
    showNotice(editorMessage, "পোস্টটি GitHub-এ সংরক্ষিত হয়েছে। সাইট আপডেট হতে কিছুক্ষণ লাগতে পারে।", false);
  } catch (error) {
    document.querySelector("#save-state").textContent = "";
    showNotice(editorMessage, error.message);
  } finally {
    saveButton.disabled = false;
  }
});

document.querySelector("#delete-story").addEventListener("click", async () => {
  await deletePost(activeIndex);
});

previewToggle.addEventListener("click", () => {
  const showPreview = preview.hidden;
  if (showPreview) renderMarkdown();
  preview.hidden = !showPreview;
  bodyInput.hidden = showPreview;
  previewToggle.textContent = showPreview ? "লিখুন" : "প্রিভিউ";
});

if (!apiUrl) {
  showNotice(loginMessage, "অ্যাডমিন সার্ভার এখনো কনফিগার করা হয়নি। Cloudflare Worker চালু হলে এই ফর্মে সাইন ইন করা যাবে।");
} else {
  try {
    const savedSession = window.sessionStorage.getItem(sessionStorageKey);
    if (savedSession) {
      sessionToken = savedSession;
      openEditor().catch((error) => {
        sessionToken = "";
        showNotice(loginMessage, error.status === 401
          ? "আপনার সেশনের মেয়াদ শেষ হয়েছে। আবার সাইন ইন করুন।"
          : `আগের সেশন পুনরুদ্ধার করা যায়নি: ${error.message}`);
      });
    }
  } catch {
    showNotice(loginMessage, "এই ব্রাউজারে সেশন পুনরুদ্ধার করা যাচ্ছে না। Storage অনুমতি চালু করে আবার চেষ্টা করুন।");
  }
}
