/**
 * GET a GitHub REST path in a workflow step. Throws when the answer cannot be read, so that a
 * caller has to decide what "unknown" means instead of receiving an empty list.
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function githubGet(path, { token, attempts = 4, backoffMs = 2000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let problem;
    try {
      const res = await fetch(`https://api.github.com/${path}`, {
        headers: {
          accept: 'application/vnd.github+json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.ok) return await res.json();
      problem = new Error(`GitHub API ${res.status} for ${path}`);
      if (res.status < 500) throw Object.assign(problem, { final: true });
    } catch (error) {
      if (error.final) throw error;
      problem = error;
    }
    if (attempt >= attempts) throw problem;
    await wait(backoffMs * 2 ** (attempt - 1));
  }
}

/** Every item of a paged list. `key` names the array in each page. */
export async function githubGetAll(path, key, options) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const body = await githubGet(`${path}${sep}per_page=100&page=${page}`, options);
    items.push(...body[key]);
    if (body[key].length < 100) return items;
  }
}
