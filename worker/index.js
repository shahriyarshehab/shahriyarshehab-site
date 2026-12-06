const encoder = new TextEncoder();
const sessionLifetimeSeconds = 60 * 60;
const githubApiVersion = "2022-11-28";
const maximumImageBytes = 5 * 1024 * 1024;
const maximumUploadRequestBytes = 7_000_000;

function jsonResponse(request, data, status, env) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  });
  const origin = request.headers.get("Origin");
  if (origin === env.ALLOWED_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, value));
}

async function makeSession(username, secret) {
  const payload = encoder.encode(JSON.stringify({
    sub: username,
    exp: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds,
  }));
  const encoded = encodeBase64Url(payload);
  const signature = await hmac(encoder.encode(encoded), secret);
  return `${encoded}.${encodeBase64Url(signature)}`;
}

async function verifySession(token, secret, username) {
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra) return false;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key, decodeBase64Url(encodedSignature), encoder.encode(encodedPayload));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload)));
    return payload.sub === username && Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

async function passwordMatches(password, expectedPassword) {
  const message = encoder.encode("shahriyar-vlog-admin-password-check-v1");
  const [actual, expected] = await Promise.all([hmac(message, password), hmac(message, expectedPassword)]);
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < Math.max(actual.length, expected.length); index += 1) {
    difference |= (actual[index] || 0) ^ (expected[index] || 0);
  }
  return difference === 0;
}

function authorized(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer ([A-Za-z0-9._-]{1,2048})$/);
  if (!match || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return Promise.resolve(false);
  return verifySession(match[1], env.SESSION_SECRET, env.ADMIN_USERNAME);
}

function decodeGitHubFile(content) {
  const binary = atob(content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeGitHubFile(content) {
  const bytes = encoder.encode(content);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function readBoundedBody(request, maximumBytes, message) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel();
        throw Object.assign(new Error(message), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function validatePosts(value) {
  if (!Array.isArray(value) || value.length > 100) throw new Error("পোস্টের তালিকায় সর্বোচ্চ ১০০টি লেখা রাখা যাবে।");
  return value.map((post) => {
    if (!post || typeof post !== "object" || Array.isArray(post)) throw new Error("পোস্টের তথ্য সঠিক নয়।");
    const fields = ["title", "date", "category", "cover", "excerpt", "body"];
    if (fields.some((field) => typeof post[field] !== "string")) throw new Error("পোস্টের কিছু তথ্য অনুপস্থিত।");
    const title = post.title.trim();
    const category = post.category.trim();
    const date = post.date;
    const cover = post.cover.trim();
    const excerpt = post.excerpt.trim();
    const body = post.body.trim();
    if (!title || title.length > 160) throw new Error("শিরোনাম ১–১৬০ অক্ষরের মধ্যে হতে হবে।");
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new Error("প্রকাশের তারিখটি সঠিক নয়।");
    }
    if (!category || category.length > 50) throw new Error("বিভাগ ১–৫০ অক্ষরের মধ্যে হতে হবে।");
    if (cover.length > 2048) throw new Error("ছবির URL অনেক বড়।");
    if (cover && !cover.startsWith("/assets/uploads/") && !/^https:\/\//i.test(cover)) {
      throw new Error("প্রচ্ছদ ছবির URL অবশ্যই HTTPS হতে হবে।");
    }
    if (excerpt.length > 500 || !excerpt) throw new Error("সংক্ষিপ্ত পরিচিতি ১–৫০০ অক্ষরের মধ্যে হতে হবে।");
    if (body.length > 100000 || !body) throw new Error("পোস্টের লেখা ১–১০০,০০০ অক্ষরের মধ্যে হতে হবে।");
    if (typeof post.published !== "boolean") throw new Error("প্রকাশনার অবস্থা সঠিক নয়।");
    return { title, date, category, cover, excerpt, published: post.published, body };
  });
}

function githubHeaders(env) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": githubApiVersion,
    "Content-Type": "application/json",
    "User-Agent": "shahriyarshehab-vlog-admin",
  };
}

async function fetchPosts(env) {
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/content/posts.json?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`;
  const response = await fetch(url, { headers: githubHeaders(env) });
  if (!response.ok) {
    if (response.status === 404) throw Object.assign(new Error(`পোস্ট ফাইলটি GitHub-এ পাওয়া যায়নি। (GitHub HTTP ${response.status})`), { status: 502 });
    throw Object.assign(new Error(`GitHub থেকে পোস্টগুলো পড়া যায়নি। (GitHub HTTP ${response.status})`), { status: 502 });
  }
  const file = await response.json();
  let data;
  try {
    data = JSON.parse(decodeGitHubFile(file.content));
  } catch {
    throw Object.assign(new Error("GitHub-এর পোস্ট ফাইলটি সঠিক JSON নয়।"), { status: 502 });
  }
  if (!Array.isArray(data.posts)) throw Object.assign(new Error("GitHub-এর পোস্ট ফাইলে পোস্টের তালিকা নেই।"), { status: 502 });
  return { posts: data.posts, sha: file.sha };
}

async function savePosts(request, env) {
  const rawBody = await request.text();
  if (encoder.encode(rawBody).length > 750000) throw Object.assign(new Error("পোস্টের ফাইলটি অনেক বড়।"), { status: 413 });
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw Object.assign(new Error("পোস্টের তথ্য সঠিক JSON নয়।"), { status: 400 });
  }
  if (typeof body.sha !== "string" || !/^[a-f0-9]{40}$/i.test(body.sha)) throw Object.assign(new Error("লেখার সংস্করণটি সঠিক নয়। আবার লোড করে চেষ্টা করুন।"), { status: 400 });
  const posts = validatePosts(body.posts);
  const content = `${JSON.stringify({ posts }, null, 2)}\n`;
  if (encoder.encode(content).length > 700000) throw Object.assign(new Error("সব পোস্ট মিলিয়ে ফাইলের আকার ৭০০ KB-এর বেশি হতে পারবে না।"), { status: 413 });

  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/content/posts.json`;
  const response = await fetch(url, {
    method: "PUT",
    headers: githubHeaders(env),
    body: JSON.stringify({
      message: "Update vlog posts from admin",
      content: encodeGitHubFile(content),
      sha: body.sha,
      branch: env.GITHUB_BRANCH,
    }),
  });
  if (response.status === 409 || response.status === 422) {
    throw Object.assign(new Error("এই লেখাটি অন্য কোথাও বদলেছে। পোস্টগুলো আবার লোড করে পরিবর্তনটি পুনরায় করুন।"), { status: 409 });
  }
  if (!response.ok) throw Object.assign(new Error("GitHub-এ পোস্ট সংরক্ষণ করা যায়নি। অ্যাডমিন টোকেনের Contents write access যাচাই করুন।"), { status: 502 });
  const result = await response.json();
  if (typeof result.content?.sha !== "string") throw Object.assign(new Error("GitHub সংরক্ষণের নিশ্চিত উত্তর দেয়নি।"), { status: 502 });
  return { sha: result.content.sha };
}

function validateUploadedImage(dataUrl) {
  const match = typeof dataUrl === "string"
    ? /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
    : null;
  if (!match) throw Object.assign(new Error("JPG, PNG, WebP অথবা GIF ছবি বেছে নিন।"), { status: 400 });

  const [, contentType, base64] = match;
  let bytes;
  try {
    const binary = atob(base64);
    bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    throw Object.assign(new Error("ছবির ফাইলটি সঠিকভাবে পড়া যায়নি।"), { status: 400 });
  }
  if (!bytes.length || bytes.length > maximumImageBytes) {
    throw Object.assign(new Error("ছবির আকার ৫ MB-এর কম হতে হবে।"), { status: 413 });
  }

  const startsWith = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  let extension;
  if (contentType === "image/jpeg" && startsWith(0xff, 0xd8, 0xff)) extension = "jpg";
  else if (contentType === "image/png" && startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) extension = "png";
  else if (contentType === "image/webp" && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") extension = "webp";
  else if (contentType === "image/gif" && ["GIF87a", "GIF89a"].includes(ascii(0, 6))) extension = "gif";
  else throw Object.assign(new Error("ছবির ফাইলের ধরনটি সঠিক নয়।"), { status: 400 });

  return { base64, extension };
}

async function uploadImage(request, env) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > maximumUploadRequestBytes) {
    throw Object.assign(new Error("ছবির আপলোডটি অনেক বড়। ৫ MB-এর কম ছবি বেছে নিন।"), { status: 413 });
  }

  const rawBody = await readBoundedBody(request, maximumUploadRequestBytes, "ছবির আপলোডটি অনেক বড়। ৫ MB-এর কম ছবি বেছে নিন।");
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw Object.assign(new Error("ছবির তথ্য সঠিক JSON নয়।"), { status: 400 });
  }

  const { base64, extension } = validateUploadedImage(body?.data);
  const path = `assets/uploads/cover-${crypto.randomUUID()}.${extension}`;
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;
  const response = await fetch(url, {
    method: "PUT",
    headers: githubHeaders(env),
    body: JSON.stringify({
      message: "Upload vlog cover photo",
      content: base64,
      branch: env.GITHUB_BRANCH,
    }),
  });
  if (!response.ok) {
    console.error(JSON.stringify({ event: "cover_photo_upload_rejected", status: response.status }));
    throw Object.assign(new Error(`ছবিটি GitHub-এ সংরক্ষণ করা যায়নি (HTTP ${response.status})। GitHub token-এর Contents write access যাচাই করুন।`), { status: 502 });
  }
  const result = await response.json();
  if (result.content?.path !== path) {
    throw Object.assign(new Error("GitHub ছবির আপলোড নিশ্চিত করতে পারেনি।"), { status: 502 });
  }
  return { path: `/${path}` };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin !== env.ALLOWED_ORIGIN) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return jsonResponse(request, {}, 204, env);

    const url = new URL(request.url);
    if (url.pathname === "/api/login" && request.method === "POST") {
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const limit = await env.LOGIN_LIMITER.limit({ key: ip });
      if (!limit.success) return jsonResponse(request, { error: "অনেকবার চেষ্টা করা হয়েছে। এক মিনিট পরে আবার চেষ্টা করুন।" }, 429, env);
      if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
        return jsonResponse(request, { error: "অ্যাডমিন লগইন এখনো Cloudflare-এ কনফিগার করা হয়নি।" }, 503, env);
      }
      if (Number(request.headers.get("Content-Length") || 0) > 4096) {
        return jsonResponse(request, { error: "লগইন তথ্য অনেক বড়।" }, 413, env);
      }
      let credentials;
      try {
        credentials = await request.json();
      } catch {
        return jsonResponse(request, { error: "লগইন তথ্য সঠিকভাবে পাঠানো হয়নি।" }, 400, env);
      }
      const username = typeof credentials.username === "string" ? credentials.username.slice(0, 100) : "";
      const password = typeof credentials.password === "string" ? credentials.password.slice(0, 1024) : "";
      const passwordValid = await passwordMatches(password || "\0", env.ADMIN_PASSWORD);
      if (!password || username !== env.ADMIN_USERNAME || !passwordValid) {
        return jsonResponse(request, { error: "ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।" }, 401, env);
      }
      const token = await makeSession(env.ADMIN_USERNAME, env.SESSION_SECRET);
      return jsonResponse(request, { token, expiresIn: sessionLifetimeSeconds }, 200, env);
    }

    if (url.pathname === "/api/content" && request.method === "GET") {
      if (!(await authorized(request, env))) return jsonResponse(request, { error: "সেশন শেষ হয়েছে। আবার সাইন ইন করুন।" }, 401, env);
      try {
        return jsonResponse(request, await fetchPosts(env), 200, env);
      } catch (error) {
        return jsonResponse(request, { error: error.message }, error.status || 502, env);
      }
    }

    if (url.pathname === "/api/content" && request.method === "PUT") {
      if (!(await authorized(request, env))) return jsonResponse(request, { error: "সেশন শেষ হয়েছে। আবার সাইন ইন করুন।" }, 401, env);
      const contentLength = Number(request.headers.get("Content-Length") || 0);
      if (contentLength > 750000) return jsonResponse(request, { error: "পোস্টের ফাইলটি অনেক বড়।" }, 413, env);
      let result;
      try {
        result = await savePosts(request, env);
      } catch (error) {
        return jsonResponse(request, { error: error.message }, error.status || 400, env);
      }
      return jsonResponse(request, result, 200, env);
    }

    if (url.pathname === "/api/upload" && request.method === "POST") {
      if (!(await authorized(request, env))) return jsonResponse(request, { error: "সেশন শেষ হয়েছে। আবার সাইন ইন করুন।" }, 401, env);
      try {
        return jsonResponse(request, await uploadImage(request, env), 200, env);
      } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 502;
        return jsonResponse(request, { error: error.message }, status, env);
      }
    }

    return jsonResponse(request, { error: "এই ঠিকানাটি পাওয়া যায়নি।" }, 404, env);
  },
};
