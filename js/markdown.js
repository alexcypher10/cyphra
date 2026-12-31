// Creates an element with optional text.
export function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// Appends text to a node, formatting inline code, bold, italic and links.
function inline(node, text) {
  const pattern =
    /`([^`]+)`|\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    node.append(text.slice(last, match.index));
    const [whole, code, bold, italic, label, url] = match;
    if (code) node.append(el("code", code));
    else if (url) {
      const link = el("a", label);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      node.append(link);
    } else {
      const child = el(bold ? "strong" : "em");
      inline(child, bold || italic);
      node.append(child);
    }
    last = match.index + whole.length;
  }
  node.append(text.slice(last));
}

// Builds a code block with a copy button.
function codeBlock(code) {
  const box = el("div", "", "code");
  const copy = el("button", "Copy", "link");
  copy.type = "button";
  copy.onclick = () =>
    navigator.clipboard.writeText(code).then(() => {
      copy.textContent = "Copied";
    });
  box.append(copy, el("pre", code));
  return box;
}

// Turns markdown into safe DOM nodes without using innerHTML.
export function markdown(source) {
  const root = document.createDocumentFragment();
  let list = null;
  let paragraph = null;
  let code = null;
  for (const line of source.split("\n")) {
    if (line.trim().startsWith("```")) {
      if (code) {
        root.append(codeBlock(code.join("\n")));
        code = null;
      } else code = [];
      list = paragraph = null;
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const item = line.match(/^\s*(?:[-*]|(\d+)\.)\s+(.*)/);
    const heading = line.match(/^#{1,6}\s+(.*)/);
    if (item) {
      const tag = item[1] ? "OL" : "UL";
      if (list?.tagName !== tag) {
        list = el(tag);
        if (item[1]) list.start = Number(item[1]);
        root.append(list);
      }
      const entry = el("li");
      inline(entry, item[2]);
      list.append(entry);
      paragraph = null;
    } else if (heading) {
      const title = el("h3");
      inline(title, heading[1]);
      root.append(title);
      list = paragraph = null;
    } else if (!line.trim()) {
      paragraph = null;
    } else {
      if (!paragraph) {
        paragraph = el("p");
        root.append(paragraph);
        list = null;
      } else paragraph.append(el("br"));
      inline(paragraph, line);
    }
  }
  if (code) root.append(codeBlock(code.join("\n")));
  return root;
}
