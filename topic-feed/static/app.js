// Shows the feed. The server does the collecting, this file only draws it.

const $ = (id) => document.getElementById(id);
const SUGGESTED = ["AI", "Climate", "Space", "Cricket", "Startups"];

let topics = [];       // what the feed is about now
let data = null;       // the last answer from the server
let platform = "All";  // platform filter
let newest = false;    // false: platforms take turns, true: strictly by time
let request = null;    // lets a newer request cancel an older one

async function load(text) {
  request?.abort();
  const mine = (request = new AbortController());
  $("status").textContent = "Collecting posts…";
  $("feed").setAttribute("aria-busy", "true");
  try {
    const response = await fetch(`/api/feed?q=${encodeURIComponent(text)}`, { signal: mine.signal });
    const answer = await response.json();
    if (!response.ok) throw new Error(typeof answer.detail === "string" ? answer.detail : "That topic is too long.");
    data = answer;
    topics = answer.topics;
    platform = "All";
    history.replaceState(null, "", `?q=${encodeURIComponent(topics.join(", "))}`);
    draw();
  } catch (error) {
    if (mine.signal.aborted) return;
    $("status").textContent = error instanceof TypeError ? "The server can't be reached. Check your connection and try again." : error.message;
  } finally {
    if (request === mine) $("feed").removeAttribute("aria-busy");
  }
}

// ---------- drawing ----------
// Everything is added as text, never as HTML, because posts are written by strangers.

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function link(text, href) {
  const node = element("a", text);
  node.href = href;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
  return node;
}

function chip(text, pressed, onclick) {
  const node = element("button", text);
  node.type = "button";
  if (pressed !== null) node.setAttribute("aria-pressed", pressed);
  node.onclick = onclick;
  return node;
}

function draw() {
  // Topic chips: pressing one removes it, which reloads the feed.
  $("topics").replaceChildren(...topics.map((topic) => {
    const node = chip(`${topic} ×`, null, () => {
      const left = topics.filter((other) => other !== topic);
      if (left.length) load(left.join(", ")); else clear();
    });
    node.setAttribute("aria-label", `Remove ${topic}`);
    return node;
  }));

  const working = data.sources.filter((source) => source.count);
  $("filters").replaceChildren(
    ...["All", ...working.map((source) => source.name)].map((name) => chip(name, name === platform, () => { platform = name; draw(); })),
    chip("Newest first", newest, () => { newest = !newest; draw(); }),
    chip("Refresh", null, () => load(topics.join(", "))),
  );

  let posts = data.posts.filter((post) => platform === "All" || post.platform === platform);
  if (newest) posts = [...posts].sort((a, b) => b.published.localeCompare(a.published));
  $("feed").replaceChildren(...posts.map(card));

  const problems = data.sources.filter((source) => source.problem).map((source) => `${source.name} ${source.problem.startsWith("off") ? "is " : ""}${source.problem}`);
  const empty = data.sources.filter((source) => !source.count && !source.problem).map((source) => source.name);
  const asked = data.sources.filter((source) => !source.problem.startsWith("off"));
  let text = `${posts.length} ${posts.length === 1 ? "post" : "posts"} from ${platform === "All" ? working.map((source) => source.name).join(", ") : platform}.`;
  if (!posts.length) text = asked.every((source) => source.problem) ? "None of the platforms answered. Press Refresh in a minute." : "No recent posts found. Try a broader word.";
  if (empty.length) text += ` Nothing recent on ${empty.join(", ")}.`;
  if (problems.length) text += ` ${problems.join(". ")}.`;
  $("status").textContent = text;
}

function clear() {
  topics = [];
  data = null;
  $("topics").replaceChildren(...SUGGESTED.map((topic) => chip(topic, null, () => load(topic))));
  $("filters").replaceChildren();
  $("feed").replaceChildren();
  $("status").textContent = "Type a topic to start, or pick one.";
  history.replaceState(null, "", location.pathname);
}

function card(post) {
  const node = element("article");
  const top = element("p", "", "top");
  top.append(element("span", post.platform, `badge ${post.platform.toLowerCase().replace(" ", "-")}`));
  top.append(post.creator_url ? link(post.creator, post.creator_url) : element("span", post.creator));
  const time = element("time", ago(post.published));
  time.dateTime = post.published;
  time.title = new Date(post.published).toLocaleString();
  top.append(time);
  node.append(top);

  if (post.title) node.append(element("h2", post.title));
  const media = mediaFor(post);
  if (media) node.append(media);
  if (post.text) node.append(element("p", post.text, "text"));

  const bottom = element("p", "", "bottom");
  bottom.append(link(`View original on ${post.platform}`, post.url));
  if (post.link) bottom.append(link("Read the linked article", post.link));
  node.append(bottom);
  return node;
}

function mediaFor(post) {
  if (!post.image && post.kind !== "video") return null;
  const box = element("div", "", "media");
  if (post.image) {
    const image = element("img");
    image.src = post.image;
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.onerror = () => image.remove();
    box.append(image);
  }
  if (post.kind === "video") {
    const play = element("button", "▶ Play video", "play");
    play.type = "button";
    play.onclick = () => box.replaceChildren(post.player ? playerFrame(post) : videoFile(post));
    box.append(play);
  }
  return box;
}

function playerFrame(post) {
  const frame = element("iframe");
  frame.src = post.player;
  frame.title = post.title || "Video";
  frame.allow = "fullscreen; encrypted-media; picture-in-picture";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-presentation");
  return frame;
}

function videoFile(post) {
  const video = element("video");
  video.src = post.video;
  video.controls = true;
  video.autoplay = true;
  return video;
}

function ago(published) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(published)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

// ---------- page events ----------

// Typing a new topic starts a new feed. Starting with + adds to the current one: "+robotics".
$("form").onsubmit = (event) => {
  event.preventDefault();
  const text = $("topic").value.trim();
  if (!text) return;
  load(text.startsWith("+") ? [...topics, text.slice(1)].join(", ") : text);
  $("topic").value = "";
};

const shared = new URLSearchParams(location.search).get("q"); // read it before clear() empties the address bar
clear();
if (shared) load(shared);
