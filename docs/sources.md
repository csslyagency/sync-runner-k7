# Job sources: what each platform allows

Written by `npm run sources-doc` from `lib/source-facts.ts`; don't edit it here. The app shows the same on *Job sources* (`/sources`, `/c/sources`, `/f/sources`).

The rules it follows: official feeds and APIs only, no more often than each asks, under ColdDoor's own name (`User-Agent: ColdDoor/1.0`), with each listing's own link and its source named. A page that couldn't be read is said to be unread: silence isn't taken for permission. A program on GitHub that reads a platform is no permission to read it either.

**Read automatically**: a public feed whose terms allow it. **Needs your credentials**: possible with your own key or account. **Needs their permission**: only once the platform agrees in writing. **Search links only**: ColdDoor writes the search, you open it. **Manual only**: no feed it may read; add what you find by hand (client work). **Not allowed**: their terms rule it out. A source that's failing right now says so on its page and on *Health*.

## At a glance

| Platform | Regular Jobs | Contractor and Freelance | Read at most every | Checked |
|---|---|---|---|---|
| Company job boards | Read automatically | Read automatically | 1 h | 2026-12-23 |
| Large companies' job list (Stapply) | Read automatically | – | 1 h | 2027-01-01 |
| Hacker News | Read automatically | Read automatically | 20 min / 6 h | 2026-12-23 |
| Himalayas | Read automatically | Read automatically | 1 h | 2026-12-22 |
| Jobicy | Read automatically | Read automatically | 2 h | 2026-12-22 |
| Remote OK | Read automatically | Read automatically | 1 h | 2026-12-22 |
| We Work Remotely | Read automatically | Read automatically | 1 h | 2026-12-22 |
| Working Nomads | Read automatically | – | 2 h | 2026-12-23 |
| Workable job search | Read automatically | – | 2 h | 2026-12-23 |
| Arbeitnow | Read automatically | Manual only | 1 h | 2026-12-23 |
| 4 Day Week | Read automatically | Read automatically | 3 h | 2026-12-23 |
| OpenTrain AI | – | Read automatically | 1 h | 2026-12-23 |
| AI Trainer (aitrainer.work) | – | Read automatically | 12 h | 2026-12-23 |
| WordPress Jobs | – | Read automatically | 3 h | 2026-12-29 |
| Python Job Board | – | Read automatically | 6 h | 2026-12-29 |
| RemoteJobs.org | – | Read automatically | 3 h | 2026-12-23 |
| Venture firms' job boards | Read automatically | – | 1 h | 2026-12-23 |
| Funding news | Read automatically | – | 1 h | 2026-12-23 |
| Google for Jobs (JSearch) | Needs your credentials | Needs your credentials | 12 h | 2026-12-22 |
| Adzuna | Needs their permission | – | 6 h | 2026-12-23 |
| Jooble | Needs your credentials | – | 6 h | 2026-12-23 |
| LinkedIn job-alert emails | Needs your credentials | – | – | 2026-12-23 |
| Upwork | – | Needs your credentials | – | 2026-12-22 |
| Freelancer.com | – | Needs their permission | – | 2026-12-22 |
| Discord | – | Needs your credentials | – | 2026-12-22 |
| X (Twitter) | Search links only | Needs your credentials | – | 2026-12-22 |
| Product Hunt | – | Needs your credentials | – | 2026-12-22 |
| Y Combinator's own pages | Needs their permission | – | – | 2026-12-23 |
| LinkedIn | Search links only | Search links only | – | 2026-12-23 |
| Reddit | Search links only | Search links only | – | 2026-12-23 |
| Indeed | Search links only | Search links only | – | 2026-12-23 |
| Naukri | Search links only | Not allowed | – | 2026-12-22 |
| Wellfound | Search links only | Not allowed | – | 2026-12-23 |
| Foundit | Search links only | – | – | 2026-12-23 |
| hirist and iimjobs | Search links only | – | – | 2026-12-23 |
| Glassdoor | Search links only | – | – | 2026-12-23 |
| Instahyre | Search links only | Manual only | – | 2026-12-23 |
| Cutshort | Search links only | Not allowed | – | 2026-12-23 |
| Toptal | – | Not allowed | – | 2026-12-23 |
| Contra | – | Not allowed | – | 2026-12-23 |
| Arc.dev | – | Not allowed | – | 2026-12-23 |
| Braintrust | – | Not allowed | – | 2026-12-22 |
| Remotive | Not allowed | Not allowed | – | 2026-12-23 |
| Get on Board | – | Manual only | – | 2026-12-22 |
| SmartRecruiters | Not allowed | – | – | 2026-12-22 |
| Personio | Not allowed | – | – | 2026-12-22 |
| Fiverr | – | Manual only | – | 2026-12-22 |
| Guru | – | Manual only | – | 2026-12-23 |
| Malt | – | Manual only | – | 2026-12-22 |
| Workana | – | Manual only | – | 2026-12-22 |
| Truelancer | – | Manual only | – | 2026-12-22 |
| Twine | – | Manual only | – | 2026-12-23 |
| PeoplePerHour | – | Manual only | – | 2026-12-23 |
| Flexiple | – | Manual only | – | 2026-12-22 |
| Lemon.io | – | Manual only | – | 2026-12-22 |
| Gun.io | – | Manual only | – | 2026-12-22 |
| Indie Hackers | – | Manual only | – | 2026-12-22 |

## Each one

### Company job boards

- **Regular Jobs** (Read automatically): Roles like yours on about 47,000 companies' own careers pages: in your country, remote, or with visa help. A slice every hour: pages with roles about daily, quiet ones every two weeks.
- **Client work** (Read automatically): Contract, freelance and part-time roles on companies' own careers pages, when the page labels them so or their title says it.
- **How:** Each company's own public careers feed or page, on the hiring systems listed below. Found through Stapply's open directory (CC0), companies' own sites and job posts.
- **Access:** None
- **Cost:** Free
- **Limit:** No numbers given (Greenhouse and Comeet say they may slow a reader down). Lever gets one request a second.
- **Keeping and showing:** Public job adverts. One that leaves the company's list is marked closed.
- **Credit:** The company's careers page is named and linked
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Live run of 22 Dec 2026: 47,403 boards known, 38,171 read so far, 1,102 with roles. All 19 hiring systems answered a plain request on 23 Dec.
- **Read on 23 December 2026:** <https://docs.greenhouse.io/job-board.html>, <https://github.com/lever/postings-api>, <https://developers.ashbyhq.com/docs/public-job-posting-api>, <https://docs.recruitee.com/reference/offers>

### Large companies' job list (Stapply)

- **Regular Jobs** (Read automatically): Roles like yours at large companies, in your country or remote. The list itself is new once a day.
- **How:** Its free list of open jobs, made anew each day. ColdDoor takes seven hiring systems of large companies from it that it doesn't read itself: Workday, Phenom, Oracle, Eightfold, Darwinbox, TalentBrew and Avature. Nothing is asked of those systems. Wellfound, Personio and SmartRecruiters are in the list too and aren't taken, as their own rules keep programs out.
- **Access:** None
- **Cost:** Free. Its paid API isn't used.
- **Limit:** None stated; looked at once an hour and read only when it has changed
- **Keeping and showing:** Everything but the postings' own words is CC0 1.0, for job boards too. The words belong to the employers.
- **Credit:** None asked for these systems; each opening links to the employer's own page
- **Applying:** On the employer's own page, where many ask for an account first. The extension hasn't been tried on these forms yet.
- **Tested:** Read in full on 1 January 2027 into a throwaway database: of 2.1 million openings in the seven files, 2,459 at 486 companies were kept for a made-up full-stack developer in India. The live site hasn't read it yet.
- **Read on 1 January 2027:** <https://www.stapply.ai/terms>, <https://data.stapply.ai>

### Hacker News

- **Regular Jobs** (Read automatically): Founders' and engineers' own hiring posts, often with an address to write to, and YC startups' job ads.
- **Client work** (Read automatically): Contract, freelance and part-time posts in the monthly “Who is hiring?” thread, and SEEKING FREELANCER posts.
- **How:** Its official public APIs: the monthly “Who is hiring?” thread and YC startups' job ads
- **Access:** None
- **Cost:** Free
- **Limit:** No limit stated
- **Keeping and showing:** Public posts. A deleted one is marked closed.
- **Credit:** Hacker News is named and each post linked
- **Applying:** As the post says, often an email to the person who wrote it. Your own approval rules decide what ColdDoor sends.
- **Tested:** Live run of 22 Dec 2026: 630 posts stored. The job ads were read once on 23 Dec (31 listed).
- **Read on 23 December 2026:** <https://github.com/HackerNews/API>, <https://hn.algolia.com/api>

### Himalayas

- **Regular Jobs** (Read automatically): Remote roles like yours, open worldwide or to your country.
- **Client work** (Read automatically): Remote contractor roles, searched by your titles, page by page: open worldwide or to your countries.
- **How:** Its public jobs API
- **Access:** None
- **Cost:** Free
- **Limit:** 60 requests a minute; its search changes about once an hour
- **Keeping and showing:** May be shown in your own app; expired roles must go; never passed on to other job sites
- **Credit:** A visible link to Himalayas, and its own application link on Apply
- **Applying:** Through the role's own application link
- **Tested:** Live run of 22 Dec 2026: 389 roles for Regular Jobs, 40 for client work
- **Read on 22 December 2026:** <https://himalayas.app/docs/remote-jobs-api>

### Jobicy

- **Regular Jobs** (Read automatically): Remote roles, from your field's categories and your part of the world.
- **Client work** (Read automatically): Remote contract roles, in your field's categories and your part of the world.
- **How:** Its public jobs API: the last 7 days, about 3 hours late
- **Access:** None
- **Cost:** Free (a paid key for direct application links exists; not used)
- **Limit:** Once an hour at most, and not in the first minute of an hour
- **Keeping and showing:** May be kept and shown with credit; closed roles are marked closed
- **Credit:** Jobicy is named, and Apply goes to its job page
- **Applying:** From Jobicy's job page
- **Tested:** Live run of 22 Dec 2026: 3 roles for Regular Jobs, 100 for client work
- **Read on 22 December 2026:** <https://jobicy.com/jobs-rss-feed>, <https://github.com/Jobicy/remote-jobs-api>

### Remote OK

- **Regular Jobs** (Read automatically): Remote roles like yours.
- **Client work** (Read automatically): Remote roles; a few are contract or part-time.
- **How:** Its public API (the terms are the feed's first entry)
- **Access:** None
- **Cost:** Free
- **Limit:** None stated
- **Keeping and showing:** May be shown when it links back
- **Credit:** A followed link to Remote OK, named as the source; its logo isn't used
- **Applying:** From Remote OK's job page
- **Tested:** Live run of 22 Dec 2026: 13 roles for Regular Jobs, 99 for client work
- **Read on 22 December 2026:** <https://remoteok.com/api>

### We Work Remotely

- **Regular Jobs** (Read automatically): Remote roles, from the categories of your field.
- **Client work** (Read automatically): Remote roles; about a fifth are contract.
- **How:** Its public RSS feeds (its API is for partners only)
- **Access:** None
- **Cost:** Free
- **Limit:** None stated
- **Keeping and showing:** May be shown when it links back
- **Credit:** We Work Remotely is named and linked
- **Applying:** From We Work Remotely's job page
- **Tested:** Live run of 22 Dec 2026: 253 roles for Regular Jobs, 100 for client work
- **Read on 22 December 2026:** <https://weworkremotely.com/remote-job-rss-feed>

### Working Nomads

- **Regular Jobs** (Read automatically): Remote roles like yours.
- **How:** Its public feed. No terms for it could be read (its terms page is gone); its robots.txt allows everything.
- **Access:** None
- **Cost:** Free
- **Limit:** None stated
- **Keeping and showing:** Nothing stated. Shown with a link back, and marked closed when it goes.
- **Credit:** Working Nomads is named and linked
- **Applying:** From its job page
- **Tested:** Live run of 22 Dec 2026: 8 roles. A plain request was answered on 23 Dec.
- **Read on 23 December 2026:** <https://www.workingnomads.com/robots.txt>

### Workable job search

- **Regular Jobs** (Read automatically): Roles like yours, remote and in your country.
- **How:** Its public job search. Its terms don't mention programs; robots.txt allows the address read.
- **Access:** None
- **Cost:** Free
- **Limit:** None stated. It answers about ten requests from a server and refuses the rest, so ColdDoor makes nine at most and takes its searches in turn
- **Keeping and showing:** Its terms allow use for finding and applying to jobs
- **Credit:** Workable is named and the job page linked
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Read by the scheduled runs of 23 Dec 2026: about 32 developer roles each time, then refused. All 18 requests from a home connection: 119 roles.
- **Read on 23 December 2026:** <https://jobs.workable.com/terms>, <https://jobs.workable.com/robots.txt>

### Arbeitnow

- **Regular Jobs** (Read automatically): English-friendly roles, remote or with visa help, mostly in Germany.
- **Client work** (Manual only): Jobs in Germany and Europe. Regular Jobs reads it. Only about 3 in 600 of its listings were remote contract or part-time work, so client work doesn't.
- **How:** Its public jobs API, updated hourly
- **Access:** None
- **Cost:** Free for now: a commercial product is asked to agree a monthly fee
- **Limit:** None stated
- **Keeping and showing:** May be shown when it links back
- **Credit:** Arbeitnow is named and linked
- **Applying:** From its job page
- **Tested:** Live run of 22 Dec 2026: 53 roles. A plain request was answered on 23 Dec.
- **Read on 23 December 2026:** <https://www.arbeitnow.com/blog/job-board-api>, <https://www.arbeitnow.com/terms>

### 4 Day Week

- **Regular Jobs** (Read automatically): Remote roles with shorter weeks.
- **Client work** (Read automatically): Contract, freelance and part-time roles at companies with shorter weeks.
- **How:** Its public jobs API
- **Access:** None
- **Cost:** Free
- **Limit:** 60 requests a minute; the list changes a few times a day
- **Keeping and showing:** Nothing against it stated
- **Credit:** A link back to 4dayweek.io
- **Applying:** From the job's page on 4dayweek.io
- **Tested:** Live run of 22 Dec 2026: 100 roles for Regular Jobs, 5 for client work
- **Read on 23 December 2026:** <https://4dayweek.io/developers>

### OpenTrain AI

- **Client work** (Read automatically): Paid AI-training and data work: remote, contract and part-time. Only read while somebody looks for AI-training work (Opportunity preferences → Other fields).
- **How:** Its public jobs API, the newest 100
- **Access:** None
- **Cost:** Free, for commercial sites too
- **Limit:** 600 requests a minute
- **Keeping and showing:** Anyone may repost its open jobs; closed ones must go
- **Credit:** “via OpenTrain”, with its own apply link
- **Applying:** Through OpenTrain's apply link
- **Tested:** Live run of 22 Dec 2026: 95 listings
- **Read on 23 December 2026:** <https://www.opentrain.ai/llms.txt>

### AI Trainer (aitrainer.work)

- **Client work** (Read automatically): AI-training gigs (coding, writing, expert review, languages) gathered from 20+ platforms. Only read while somebody looks for AI-training work (Opportunity preferences → Other fields).
- **How:** Its open data
- **Access:** None
- **Cost:** Free
- **Limit:** None stated
- **Keeping and showing:** Licensed CC BY 4.0: may be reused with credit
- **Credit:** A link to aitrainer.work; each listing links to its page there, never to a referral link
- **Applying:** From the gig's page on aitrainer.work
- **Tested:** Live run of 22 Dec 2026: 200 listings
- **Read on 23 December 2026:** <https://aitrainer.work/llms.txt>, <https://aitrainer.work/open-data>

### WordPress Jobs

- **Client work** (Read automatically): Site owners who need a WordPress site built, fixed or looked after.
- **How:** Its public RSS feed (the newest ten)
- **Access:** None
- **Cost:** Free
- **Limit:** None stated; robots.txt allows everything but its admin pages
- **Keeping and showing:** Nothing stated about its feed. Shown with a link back
- **Credit:** WordPress Jobs is named, and Apply goes to its job page
- **Applying:** From its job page
- **Tested:** Live read of 29 Dec 2026: 10 posts
- **Read on 29 December 2026:** <https://jobs.wordpress.net/feed/>, <https://jobs.wordpress.net/faq/>

### Python Job Board

- **Client work** (Read automatically): The few project contracts on the Python community's own job board. Its feed has no dates, so they show as “Posting time unknown”.
- **How:** Its public RSS feed (the newest twenty, without dates)
- **Access:** None
- **Cost:** Free
- **Limit:** None stated; robots.txt allows it
- **Keeping and showing:** Nothing stated about its feed. Shown with a link back
- **Credit:** The Python Job Board is named, and Apply goes to its job page
- **Applying:** From its job page
- **Tested:** Live read of 29 Dec 2026: 20 posts
- **Read on 29 December 2026:** <https://www.python.org/jobs/feed/rss/>

### RemoteJobs.org

- **Client work** (Read automatically): Remote contract, part-time and temporary roles. They arrive about three days after they're posted, so most show under “Show older ones too”.
- **How:** Its public jobs API
- **Access:** None
- **Cost:** Free
- **Limit:** 200 requests an hour
- **Keeping and showing:** May be shown with credit and its links kept; listings arrive about three days late
- **Credit:** A visible “RemoteJobs.org”, with each listing's own link kept
- **Applying:** Through the role's own application link
- **Tested:** Live read of 29 Dec 2026, searched by title
- **Read on 23 December 2026:** <https://remotejobs.org/developers>

### Venture firms' job boards

- **Regular Jobs** (Read automatically): Roles like yours at startups backed by ten venture firms.
- **How:** Venture firms' public portfolio job boards, through their sitemaps. Getro, which runs them, doesn't let its terms be read by a program, so they're unconfirmed; the boards' robots.txt allows the pages at one a second.
- **Access:** None
- **Cost:** Free
- **Limit:** One page a second
- **Keeping and showing:** Nothing stated. The role links to the company's own page.
- **Credit:** The company's page is linked
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Live run of 22 Dec 2026: 15 pages read, 1 role stored
- **Read on 23 December 2026:** <https://www.getro.com/terms>

### Funding news

- **Regular Jobs** (Read automatically): Startups that have just raised money, before they post a role.
- **How:** Public news feeds: Entrackr, YourStory, Economic Times, TechCrunch, TheSaaSNews and EU-Startups. Only the feed is read, never the article. Google News, Inc42 and Crunchbase News are left out: their own terms rule it out.
- **Access:** None
- **Cost:** Free
- **Limit:** None stated
- **Keeping and showing:** A startup's name, the round and a link to the article
- **Credit:** The article is linked
- **Applying:** Doesn't apply: it finds startups, not roles
- **Tested:** Live run of 22 Dec 2026: 246 headlines in the 12 feeds read then. Five of today's seven are unchanged since; all answered on 23 Dec.
- **Read on 23 December 2026:** <https://techcrunch.com/rss-terms-of-use/>, <https://entrackr.com/rss>, <https://yourstory.com/feed>, <https://www.eu-startups.com/feed/>, <https://www.thesaasnews.com/rss>

### Google for Jobs (JSearch)

- **Regular Jobs** (Needs your credentials): Full-time roles posted on LinkedIn, Naukri, Indeed and companies' own sites.
- **Client work** (Needs your credentials): Contract and part-time roles posted on LinkedIn, Naukri, Indeed and companies' own sites.
- **How:** Google for Jobs through the JSearch API on RapidAPI, under that vendor's terms. The permitted way to see roles posted on LinkedIn, Naukri and Indeed.
- **Access:** Your own free RapidAPI key
- **Cost:** Free plan, no card. ColdDoor never moves you to a paid one.
- **Limit:** 200 requests a month on the free plan. A workspace uses at most 6 a day, Regular Jobs 4, and both stop when RapidAPI says the plan is used up. One key used in both shares its month
- **Keeping and showing:** Roles of the last three days, linked to where they were posted
- **Credit:** “Google for Jobs”, and the site it was posted on
- **Applying:** Where the job was posted
- **Tested:** Against a stand-in only: no real key has been added yet
- **Read on 22 December 2026:** <https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch>

### Adzuna

- **Regular Jobs** (Needs their permission): Listings from many sites, in your country. A key works, but whoever adds it must agree the licence with Adzuna first.
- **How:** Its official API
- **Access:** Your own free key
- **Cost:** Free for a personal search or a public, free site. Showing its listings behind a sign-in, as ColdDoor does, needs Adzuna's commercial licence.
- **Limit:** Shown in your Adzuna account. ColdDoor makes at most 20 searches every 6 hours.
- **Keeping and showing:** Refreshed regularly; closed ones go; everything goes with your key
- **Credit:** An “Adzuna” label of at least 116 × 23 px, linked
- **Applying:** From Adzuna's page
- **Tested:** Against a stand-in only: no real key has been added yet
- **Read on 23 December 2026:** <https://developer.adzuna.com/docs/terms_of_service>

### Jooble

- **Regular Jobs** (Needs your credentials): Listings from many sites, in your country.
- **How:** Its official API. Its site itself may not be read by programs.
- **Access:** Your own free key, sent by Jooble on request
- **Cost:** Free
- **Limit:** None stated. ColdDoor makes at most 12 searches every 6 hours.
- **Keeping and showing:** Its results may be shown on your own site, in your own design
- **Credit:** Jooble is named and linked
- **Applying:** From Jooble's page
- **Tested:** Against a stand-in only: no real key has been added yet
- **Read on 23 December 2026:** <https://in.jooble.org/api/about>, <https://jooble.org/info/terms>

### LinkedIn job-alert emails

- **Regular Jobs** (Needs your credentials): The jobs in the alert emails LinkedIn already sends you.
- **How:** The job-alert emails LinkedIn sends to your own Gmail, once you switch it on. LinkedIn itself is never opened.
- **Access:** Your Gmail connection, and your say-so in Settings
- **Cost:** Free
- **Limit:** With each hourly run
- **Keeping and showing:** What's in the email, in your own account only
- **Credit:** LinkedIn is named and linked
- **Applying:** On LinkedIn, yourself
- **Tested:** With made-up alert emails in the tests
- **Read on 23 December 2026:** <https://www.linkedin.com/legal/user-agreement>

### Upwork

- **Client work** (Needs your credentials): Hourly and fixed-price projects.
- **How:** Only its GraphQL API, with a key Upwork approves after review. Its job RSS feeds ended in 2024.
- **Access:** An API key Upwork approves
- **Cost:** The API is free; proposals cost Connects
- **Limit:** Not used
- **Keeping and showing:** Personal use only; nothing kept over 24 hours
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.upwork.com/developer/documentation/graphql/api/docs/index.html>

### Freelancer.com

- **Client work** (Needs their permission): Fixed and hourly projects, contests.
- **How:** Its API, and its user agreement wants written permission for automated access
- **Access:** An app token and Freelancer.com's written permission
- **Cost:** The API is free; a few free bids, then paid
- **Limit:** Not used
- **Keeping and showing:** Refreshed at least daily, stored encrypted, never republished
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.freelancer.com/about/apiterms>, <https://developers.freelancer.com/>

### Discord

- **Client work** (Needs your credentials): Job channels in communities.
- **How:** Only a bot that a server's admins add, in the channels they allow. Reading messages is a permission Discord grants separately.
- **Access:** A bot token, and each server's admins
- **Cost:** Free
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://docs.discord.com/developers/events/gateway>

### X (Twitter)

- **Regular Jobs** (Search links only): Founders' hiring posts.
- **Client work** (Needs your credentials): Hiring posts from founders and teams.
- **How:** Its search API, paid for every post read
- **Access:** A developer account
- **Cost:** About $0.005 for each post read; nothing free. Off unless you approve the cost.
- **Limit:** Not used
- **Keeping and showing:** Deleted posts must go within 24 hours; no automated replies or messages without consent
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://docs.x.com/x-api/getting-started/pricing>

### Product Hunt

- **Client work** (Needs your credentials): New launches (possible clients), no job listings.
- **How:** Its API, for non-commercial use unless it agrees otherwise
- **Access:** A developer token
- **Cost:** Free
- **Limit:** 6,250 points every 15 minutes
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://api.producthunt.com/v2/docs>

### Y Combinator's own pages

- **Regular Jobs** (Needs their permission): Founders' names and roles at YC startups. YC startups' ads still come from Hacker News, and the startups ColdDoor knows are followed on their own careers pages.
- **How:** Nothing without YC's written permission: its terms rule out robots and scraping, though its robots.txt allows them. ColdDoor stopped reading them in December 2026.
- **Access:** YC's written permission
- **Cost:** Free
- **Limit:** Not used
- **Keeping and showing:** What was read before stays; roles nobody checks any more close after three weeks
- **Credit:** A listing you add links back to where you found it
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Off: the tests make sure no request goes there without that permission.
- **Read on 23 December 2026:** <https://www.ycombinator.com/legal>, <https://www.ycombinator.com/robots.txt>

### LinkedIn

- **Regular Jobs** (Search links only): Jobs, and founders' hiring posts.
- **Client work** (Search links only): Jobs and posts. Its listings also reach you through Google for Jobs (JSearch) and, in Regular Jobs, through its own alert emails.
- **How:** None for reading: section 8.2 rules out robots, scripts and any other way of copying its pages. ColdDoor writes the search and you open it.
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.linkedin.com/legal/user-agreement>

### Reddit

- **Regular Jobs** (Search links only): Hiring threads.
- **Client work** (Search links only): [Hiring] posts in r/forhire and similar.
- **How:** New API access stopped in 2026, RSS ended, and the public API closes in 2027. Commercial use needs Reddit's agreement.
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://redditinc.com/policies/data-api-terms>

### Indeed

- **Regular Jobs** (Search links only): All kinds of roles.
- **Client work** (Search links only): All kinds of roles. Some of its listings reach you through Google for Jobs (JSearch).
- **How:** No public job feed, and its terms rule out bots and scripts for applying
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.indeed.com/legal>

### Naukri

- **Regular Jobs** (Search links only): India roles.
- **Client work** (Not allowed): India roles. Some of its listings reach you through Google for Jobs (JSearch).
- **How:** No public job feed, and its terms rule out automated reading
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.naukri.com/termsconditions>

### Wellfound

- **Regular Jobs** (Search links only): Startup roles.
- **Client work** (Not allowed): Startup roles.
- **How:** None: its terms rule out collecting its content, by a program or by hand. Startups that use Greenhouse, Lever, Ashby or Workable are read there.
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://wellfound.com/terms>

### Foundit

- **Regular Jobs** (Search links only): India roles.
- **How:** No public job feed; its terms couldn't be read by a program
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.foundit.in>

### hirist and iimjobs

- **Regular Jobs** (Search links only): India tech roles.
- **How:** None: its terms say it keeps robots out. iimjobs is run by the same company.
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.hirist.tech/terms>

### Glassdoor

- **Regular Jobs** (Search links only): Roles, with reviews of the company.
- **How:** None: its pages are for “humans only”
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.glassdoor.com/about/terms.htm>

### Instahyre

- **Regular Jobs** (Search links only): India tech roles.
- **Client work** (Manual only): India tech roles.
- **How:** No public job feed; its terms couldn't be read by a program
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.instahyre.com/terms/>

### Cutshort

- **Regular Jobs** (Search links only): India tech roles.
- **Client work** (Not allowed): India tech roles.
- **How:** None: its terms rule out bots and scraping
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://cutshort.io/terms>

### Toptal

- **Client work** (Not allowed): Vetted freelance contracts.
- **How:** None: its terms rule out scrapers, spiders and robots
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Screening, then inside Toptal
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.toptal.com/tos>

### Contra

- **Client work** (Not allowed): Projects.
- **How:** None: its terms rule out robots, crawlers and data mining
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://contra.com/policies/terms>

### Arc.dev

- **Client work** (Not allowed): Remote contract and full-time roles.
- **How:** None: its terms rule out scripts and robots
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Arc, after vetting
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://arc.dev/terms>

### Braintrust

- **Client work** (Not allowed): Freelance and contract roles.
- **How:** None: its terms rule out unauthorised tools and mirroring
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Braintrust
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.usebraintrust.com>

### Remotive

- **Regular Jobs** (Not allowed): Remote roles.
- **Client work** (Not allowed): Remote roles.
- **How:** Its free API may not be shown to collect sign-ups, and ColdDoor works behind one. It stopped reading it in December 2026.
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://github.com/remotive-com/remote-jobs-api>

### Get on Board

- **Client work** (Manual only): Tech roles in Latin America.
- **How:** Its API wants listings shown unchanged and taken down within 24 hours, and had two remote freelance roles in 30 days
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.getonbrd.com/api-doc>

### SmartRecruiters

- **Regular Jobs** (Not allowed): Larger companies' careers pages.
- **How:** Its posting API needs the employer's key, and robots.txt turns every reader but LinkedIn away
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://developers.smartrecruiters.com/docs/posting-api>

### Personio

- **Regular Jobs** (Not allowed): European companies' careers pages.
- **How:** Its feed is for a company's own site, and robots.txt turns readers away
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** On the employer's own page. The extension can fill the form in; a CAPTCHA and the decision to send stay with you.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://developer.personio.de/>

### Fiverr

- **Client work** (Manual only): Your gigs, and buyer briefs sent to matched sellers.
- **How:** No public feed: buyers find you, and briefs arrive inside Fiverr
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Fiverr
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.fiverr.com>

### Guru

- **Client work** (Manual only): Fixed, hourly and task jobs.
- **How:** No public feed or API
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.guru.com/terms-of-service/>

### Malt

- **Client work** (Manual only): Freelance missions (Europe).
- **How:** No public feed for freelancers
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Malt
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.malt.com>

### Workana

- **Client work** (Manual only): Projects (Latin America).
- **How:** No public feed
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.workana.com>

### Truelancer

- **Client work** (Manual only): Projects (mostly India).
- **How:** No public feed
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.truelancer.com>

### Twine

- **Client work** (Manual only): Creative, tech and marketing jobs.
- **How:** None: using its content commercially, or extracting data, needs a licence
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Twine
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.twine.net/terms>

### PeoplePerHour

- **Client work** (Manual only): Projects (mostly UK).
- **How:** No public feed or API
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Prepared here, sent by you there. ColdDoor never sends a proposal or bid on a marketplace.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 23 December 2026:** <https://www.peopleperhour.com/static/terms>

### Flexiple

- **Client work** (Manual only): Vetted freelance roles.
- **How:** No public feed: screening first
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Inside Flexiple, after screening
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://flexiple.com>

### Lemon.io

- **Client work** (Manual only): Vetted contract developer roles.
- **How:** No public feed: vetting first
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Matched after vetting
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://lemon.io>

### Gun.io

- **Client work** (Manual only): Vetted contract developer roles.
- **How:** No public feed: vetting first
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Matched after vetting
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://gun.io>

### Indie Hackers

- **Client work** (Manual only): Founders' posts.
- **How:** No official API or feed
- **Access:** Your own account there
- **Cost:** As the site sets
- **Limit:** Not used
- **Keeping and showing:** Nothing is kept, except a listing you add yourself
- **Credit:** A listing you add links back to where you found it
- **Applying:** Yourself, there. ColdDoor only helps with the words.
- **Tested:** Nothing is read, so there's nothing to test.
- **Read on 22 December 2026:** <https://www.indiehackers.com>

## The hiring systems behind companies' careers pages

| System | What it says | Its page |
|---|---|---|
| Greenhouse | Documented for reading without a key | <https://docs.greenhouse.io/job-board.html> |
| Lever | Documented for reading without a key; one request a second | <https://github.com/lever/postings-api> |
| Ashby | Documented for reading without a key | <https://developers.ashbyhq.com/docs/public-job-posting-api> |
| Workable | Published jobs readable without a key | <https://help.workable.com/hc/en-us/articles/115012771647> |
| Recruitee | Documented for reading without a key | <https://docs.recruitee.com/reference/offers> |
| Gem | A public job-board API; its page needs a browser | <https://api.gem.com/job_board/v0/reference> |
| Manatal | Has a documented career-page API, and that is what's read. The terms of the career pages themselves rule tools out, so the browser extension leaves their forms to you | <https://developers.manatal.com/reference/getting-started> |
| Comeet | Its API needs the company's token, so the public careers page is read. Where it gives no posting day, the day on the opening's own page counts | <https://developers.comeet.com/reference/careers-api-overview> |
| JOIN | Its API needs the company's token, so the public careers page is read. The posting day comes from the opening's own page | <https://docs.join.com/reference> |
| Breezy HR | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read. Its feed renews the day of an old opening, so the day on the opening's own page counts when it's earlier | – |
| Keka | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Zoho Recruit | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Workday | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Teamtailor | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| BambooHR | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Rippling | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Jobvite | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read | – |
| Pinpoint | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read. Its feed gives no posting day, so it comes from the opening's own page, where that has one | – |
| JazzHR | Nothing found on reading its public careers pages by program; robots.txt allows the addresses read. Its feed gives no posting day, so it comes from the opening's own page, where that has one | – |
| Other companies' own careers pages | Openings marked up for search engines, where the site's robots.txt allows it | – |

Any other site is opened only where its robots.txt allows the address (`lib/robots.ts`), and never when its terms are known to keep programs out (`KEEP_OUT` in `lib/http.ts`).

## Looked at, and not used

- **akhilsiraswal/job-monitor** (GitHub): it has no licence, so none of its code is used. ColdDoor already reads the same hiring systems.
- **mindcase.co**: its list is gathered from LinkedIn, and its terms leave the platform's rules to whoever uses it.
- **monid.ai**: finds people and their email addresses; it isn't a source of jobs.
- **yc-oss** (GitHub): a copy of YC's directory with no licence, taken from YC's own search.
- **Google News, Inc42 and Crunchbase News** (funding news): their terms keep their feeds or pages for people, not programs.
