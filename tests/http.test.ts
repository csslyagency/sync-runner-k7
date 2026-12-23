import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { afterEach, beforeEach, mock, test } from "node:test";
import { getText, isPrivateAddress, keptOut, UA } from "../lib/http";
import { allowedBy, mayRead, robotsAllows, robotsRules } from "../lib/robots";

// The one door to other people's pages, with made-up sites: nothing here leaves this computer.
let asked: string[] = [];
let sites: Record<string, () => Response> = {};
const names: Record<string, string> = { "inside.example.test": "10.0.0.7", "mapped.example.test": "::ffff:127.0.0.1" };
beforeEach(() => {
  asked = [];
  sites = {};
  mock.method(dns, "lookup", async (host: string) => [{ address: names[host] ?? "203.0.113.9", family: 4 }]);
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.equal((init.headers as Record<string, string>)["User-Agent"], UA);
    return sites[url]?.() ?? new Response("", { status: 404 });
  });
});
afterEach(() => mock.restoreAll());
const to = (where: string) => () => new Response(null, { status: 302, headers: { location: where } });

test("a link never leads into this machine or a private network, not even through a redirect", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
  for (const url of ["http://127.0.0.1:9001/x", "http://[::1]/", "http://169.254.169.254/latest", "http://localhost/", "http://printer/", "http://db.internal/", "file:///etc/passwd", "ftp://a.example.test/", "https://me:pw@a.example.test/", "https://inside.example.test/", "https://mapped.example.test/", "nonsense"])
    assert.deepEqual(await getText(url), { ok: false, status: 0, text: "", finalUrl: url }, url);
  assert.deepEqual(asked, [], "none of them was even asked");
  sites["https://a.example.test/"] = to("http://169.254.169.254/latest/meta-data");
  sites["https://b.example.test/"] = to("https://inside.example.test/");
  assert.equal((await getText("https://a.example.test/")).ok, false);
  assert.equal((await getText("https://b.example.test/")).ok, false);
  assert.deepEqual(asked, ["https://a.example.test/", "https://b.example.test/"]);
});

test("ordinary redirects are followed, a loop isn't, and a page is only read up to its limit", async () => {
  sites = {
    "https://a.example.test/": to("/home"),
    "https://a.example.test/home": to("https://www.a.example.test/home"),
    "https://www.a.example.test/home": () => new Response("<h1>Acme</h1>"),
    "https://loop.example.test/": to("https://loop.example.test/"),
    "https://big.example.test/": () => new Response("x".repeat(5000)),
  };
  assert.deepEqual(await getText("https://a.example.test/"), { ok: true, status: 200, text: "<h1>Acme</h1>", finalUrl: "https://www.a.example.test/home" });
  assert.equal((await getText("https://loop.example.test/")).ok, false);
  assert.equal(asked.filter((u) => u.includes("loop")).length, 6);
  assert.ok((await getText("https://big.example.test/", { maxBytes: 100 })).text.length >= 100);
});

test("sites whose terms keep programs out are never opened", async () => {
  for (const host of ["www.linkedin.com", "in.indeed.com", "indeed.co.uk", "www.naukri.com", "wellfound.com", "www.glassdoor.co.in", "api.smartrecruiters.com", "acme.jobs.personio.de", "techcrunch.com", "www.ycombinator.com"]) assert.ok(keptOut(host), host);
  for (const host of ["linkedin.com.example.test", "notindeed.com", "boards-api.greenhouse.io", "acme.recruitee.com", "contrary.com", "marc.dev"]) assert.ok(!keptOut(host), host);
  sites["https://go.example.test/x"] = to("https://www.linkedin.com/jobs/view/1");
  await getText("https://go.example.test/x");
  await getText("https://www.ycombinator.com/companies/acme");
  assert.deepEqual(asked, ["https://go.example.test/x"]);
  process.env.COLDDOOR_YC_PERMISSION = "1";
  try {
    assert.ok(!keptOut("www.ycombinator.com"), "with YC's permission its pages may be read again");
  } finally {
    delete process.env.COLDDOOR_YC_PERMISSION;
  }
});

test("robots.txt: groups, wildcards, the longest rule, and what a missing or broken file means", async () => {
  const ok = (text: string, path: string) => allowedBy(robotsRules(text), path);
  const shop = "User-agent: *\nDisallow: /*?\nDisallow: /cart\nAllow: /cart/help\nDisallow: /*.pdf$\nSitemap: x";
  assert.deepEqual(["/careers", "/careers?x=1", "/cart", "/cart/help", "/a.pdf", "/a.pdf.html"].map((p) => ok(shop, p)), [true, false, false, true, false, true]);
  assert.equal(ok("User-agent: a\nUser-agent: *\nDisallow: /x # not this\n\nUser-agent: b\nDisallow: /", "/x"), false, "two names, one group");
  assert.equal(ok("User-agent: *\nDisallow: /\n\nUser-agent: ColdDoor\nDisallow: /private", "/careers"), true, "its own group comes first");
  assert.equal(ok("User-agent: *\nDisallow:", "/x"), true);
  assert.equal(ok("User-agent: *\nDisallow: /jobs\nAllow: /jobs", "/jobs"), true, "allow wins a tie");
  const nasty = `User-agent: *\nDisallow: /${"*a".repeat(2000)}$`;
  const t = performance.now();
  ok(nasty, `/${"a".repeat(5000)}b`);
  assert.ok(performance.now() - t < 50, "a hostile file takes no time");

  sites["https://yes.example.test/robots.txt"] = () => new Response("User-agent: *\nDisallow: /team");
  sites["https://down.example.test/robots.txt"] = () => new Response("", { status: 503 });
  assert.deepEqual([await robotsAllows("yes.example.test", "/careers"), await robotsAllows("yes.example.test", "/team")], [true, false]);
  assert.equal(await mayRead("https://yes.example.test/team/x?y=1"), false);
  assert.equal(await mayRead("https://none.example.test/careers"), true, "no file: free to read");
  assert.equal(await mayRead("https://down.example.test/careers"), false, "a fault of its own: not this time");
  assert.equal(await mayRead("https://www.linkedin.com/jobs/view/1"), false);
  assert.equal(asked.filter((u) => u === "https://yes.example.test/robots.txt").length, 1, "read once");
});
