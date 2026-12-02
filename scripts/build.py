"""Build the journal from the checked-in research records with standard Python."""
from collections import Counter
from html import escape
from pathlib import Path
import json
import re
import patient_stories
import patient_patterns

from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
BASE = "https://stevemurr.github.io/sarcoidosis-fieldnotes/"
ARCHIVE = "https://stevemurr.github.io/sarc-fighter/"
IMAGE_CREDIT = "https://commons.wikimedia.org/wiki/File:Sarcoidosis_-_lung_FNA_--_intermed_mag.jpg"
CATEGORIES = {"treatments": "Treatment finding", "connections": "Data connection", "hypotheses": "Research hypothesis"}
SERIES_PATH = "collections/first-signs-and-exposures"
SERIES_TITLE = "Exposure histories and the first signs of sarcoidosis"
SERIES_DEK = "A persistent cough after aircraft-carrier service, a lump that interfered with a golf grip, a change in vision. Eight posts follow the clues patients and clinicians described, the organs evaluated and the evidence for each connection."

CHARTS = [
    ("patient-reports", "Patient reports by organ", "Compare the same treatment across different forms of sarcoidosis and open the accounts behind each mark."),
    ("side-effects", "Side effects and decisions to stop", "Explore the symptoms people attributed to treatment, including cases where a helpful medicine had to be stopped."),
    ("trials", "What the clinical trials measured", "Compare lung function, skin activity, fatigue and steroid reduction within the studies that measured them."),
]


def load(name):
    return json.loads((ROOT / "content" / (name + ".json")).read_text())


def write(path, text):
    page = DOCS / path / "index.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text(text)


def link(url, name, cls=""):
    return f'<a class="{escape(cls)}" href="{escape(url)}">{escape(name)}</a>'


def sources(items):
    return '<div class="sources">' + ''.join(link(s["url"], s["label"]) for s in items) + '</div>' if items else ''


def brand(back):
    return f'<a class="brand" href="{back}" aria-label="Sarcoidosis Fieldnotes home"><i class="emblem" aria-hidden="true"></i>Sarcoidosis Fieldnotes</a>'


def layout(path, title, desc, body, script=False):
    back = "../" * len(Path(path).parts) if path else "./"
    url = BASE + (path + "/" if path else "")
    nav = (link(back + "?view=treatments#findings", "Treatments") + link(back + "?view=connections#findings", "Connections") +
           link(back + "?view=hypotheses#findings", "Hypotheses") + link(back + patient_stories.PATH + "/", "Patient stories") +
           link(back + "patterns/", "Shared patterns") + link(back + "charts/", "Charts"))
    graph_page = path == patient_stories.PATH or path.split("/")[0] == patient_patterns.PATH
    graph_css = f'<link rel="stylesheet" href="{back}assets/patient-stories.css?v=5">' if graph_page else ""
    if path.startswith(patient_patterns.PATH + "/"):
        graph_css += f'<link rel="stylesheet" href="{back}assets/pattern-reader.css?v=1">'
    title = title + " | Sarcoidosis Fieldnotes" if path else "Sarcoidosis Fieldnotes"
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)}</title><meta name="description" content="{escape(desc)}">
<link rel="canonical" href="{url}"><meta property="og:title" content="{escape(title)}"><meta property="og:description" content="{escape(desc)}"><meta property="og:url" content="{url}"><meta property="og:image" content="{BASE}assets/lung-granulomas.webp">
<link rel="stylesheet" href="{back}assets/site.css">{graph_css}</head><body><a class="skip" href="#main">Skip to content</a>
<header class="mast"><div class="wrap">{brand(back)}<nav aria-label="Main navigation">{nav}</nav></div></header>
<main id="main" class="wrap">{body}</main><footer><div class="wrap">{brand(back)}<nav aria-label="Publication">{link(back+"methods/","Methods and credits")}{link(ARCHIVE,"Podcast archive")}{link("https://github.com/stevemurr/sarcoidosis-fieldnotes","GitHub")}</nav></div></footer>
{('<script src="'+back+'assets/library.js"></script>') if script else ''}</body></html>'''


def postlink(post, back):
    return back + "posts/" + post["slug"] + "/"


def atlas(back):
    cards = []
    for slug, label, dek in CHARTS:
        url = back + "charts/" + slug + "/"
        cards.append(f'<div class="collection"><a href="{url}" aria-label="Open chart: {escape(label)}"><img loading="lazy" alt="" src="{back}assets/{slug}.png"></a><h3>{link(url,label)}</h3><p>{escape(dek)}</p></div>')
    return patient_stories.callout(back) + '<div class="collection-grid">' + ''.join(cards) + '</div>'


def matches(drug, slug):
    special = {"iv immunoglobulin":"ivig","adalimumab and biosimilars":"adalimumab",
               "systemic steroids, agent unclear":"systemic-steroids","preventive antibiotic, unnamed":"preventive-antibiotic"}
    key = drug.lower()
    return special.get(key, re.sub(r"[^a-z0-9]+", "-", key).strip("-")) == slug


def evidence_rows(post):
    matched = []
    for row in accounts:
        if post["slug"] == "systemic-steroids" and row["kind"] == "Response":
            continue
        if matches(row["drug"], post["slug"]) or (post["slug"]=="prednisone" and row["drug"]=="Systemic steroids" and "prednisone" in row["note"].lower()):
            matched.append(row)
    return matched


def records_panel(rows):
    if not rows:
        return ""
    result = ['<h2 id="accounts">Patient accounts</h2><p>Open an account to see the observation and its episode timestamps. One person may appear under both response and side effects.</p>']
    for r in rows:
        label = r.get("organ", "Side effect") + " · " + r["decision"]
        story = story_by_name.get(r["person"])
        links = list(r["links"])
        if story:
            links.append({"url": "../../" + patient_stories.PATH + "/?patient=" + story["slug"], "label": "Explore this person’s story"})
        result.append(f'<details><summary>{escape(r["person"])} <small> · {escape(label)}</small></summary><p>{escape(r["note"])}</p>{sources(links)}</details>')
    return ''.join(result)


def related(post):
    text = json.dumps(post, ensure_ascii=False).lower()
    def score(other):
        names = [other.get("drug", "")]
        if other["category"] == "connections" and post["category"] == "treatments":
            return 5 if post.get("drug",post["slug"]).lower() in json.dumps(other).lower() else 0
        overlap = len(set(post.get("tags",[])) & set(other.get("tags",[])))
        clues = set(re.findall(r"[a-z]{5,}",post["title"].lower())) & set(re.findall(r"[a-z]{5,}",other["title"].lower()))
        return overlap + len(clues) + sum(6 for name in names if len(name)>4 and name.lower() in text)
    return sorted((o for o in posts if o!=post),key=score,reverse=True)[:3]


def article(post):
    path = "posts/" + post["slug"]
    back = "../../"
    sections = post.get("sections") or [{"heading":"What the accounts show", "paragraphs":post["paragraphs"][:-1]},
                                         {"heading":"A question to test", "paragraphs":post["paragraphs"][-1:]}]
    rows = evidence_rows(post)
    toc = ''.join(link("#s"+str(i), s["heading"]) for i,s in enumerate(sections))
    if rows:
        toc += link("#accounts","Patient accounts")
    patterns = patterns_by_post.get(post["slug"], ())
    if patterns:
        toc += link("#shared-patterns", "Shared patterns")
    paragraphs = []
    for i, section in enumerate(sections):
        paragraphs.append(f'<h2 id="s{i}">{escape(section["heading"])}</h2>')
        for p in section["paragraphs"]:
            paragraphs.extend([f'<p>{escape(p["text"])}</p>', sources(p.get("links") or p.get("sources") or [])])
    kind = post["category"]
    collection = ""
    if post.get("series") == "first-signs":
        collection = " · " + link(back + SERIES_PATH + "/", "First signs and exposures")
        text = " ".join(p["text"] for s in sections for p in s["paragraphs"])
        people = [s for s in story_by_name.values() if s["name"] in text]
        if people:
            paragraphs.append('<h2 id="stories">Explore these patient stories</h2>')
            paragraphs.append(sources([{"url": back + patient_stories.PATH + "/?patient=" + s["slug"], "label": s["name"]} for s in people]))
            toc += link("#stories", "Patient stories")
    body = f'<header class="article-head"><p class="label">{link(back+"?view="+kind+"#findings",CATEGORIES[kind])}{collection}</p><h1>{escape(post["title"])}</h1><p class="deck">{escape(post["dek"])}</p></header>'
    pattern_links = ""
    if patterns:
        items = ''.join(f'<li>{link(back+"patterns/"+g["id"]+"/", g["title"])} · {len(g["people"])} stories</li>' for g in patterns)
        pattern_links = f'<section><h2 id="shared-patterns">Shared patterns in patient stories</h2><ul>{items}</ul></section>'
    body += f'<div class="reading"><aside aria-label="Contents"><p class="label">In this post</p>{toc}</aside><article class="prose">{"".join(paragraphs)}{records_panel(rows)}{pattern_links}</article></div>'
    body += '<section class="article-more"><h2>Related reading</h2><div class="next">'+''.join(f'<h3>{link(postlink(o,back),o["title"])}</h3>' for o in related(post))+'</div></section>'
    write(path,layout(path,post["title"],post["dek"],body))


def first_signs_collection():
    intro = f'<header class="intro-head"><p class="label">Research collection</p><h1 class="page-title">{SERIES_TITLE}</h1><p class="deck">{escape(SERIES_DEK)}</p></header>'
    blocks = [intro, patient_stories.callout("../../")]
    for heading in dict.fromkeys(p["section"] for p in series_posts):
        entries = []
        for post in series_posts:
            if post["section"] != heading:
                continue
            entries.append(f'<article class="entry"><h3 class="post-title">{link(postlink(post,"../../"),post["title"])}</h3><p>{escape(post["dek"])}</p></article>')
        blocks.append(f'<section class="method"><div class="section-head"><h2>{escape(heading)}</h2></div><div class="library-grid">{"".join(entries)}</div></section>')
    blocks.append('<section class="method prose"><h2>What the timelines can tell us</h2><p>An exposure might be remembered years later. A symptom might explain why someone sought care, yet a different organ provided the first tissue evidence. Each article traces those steps and identifies who reported them. Rheumatologist Arthur Yee’s tattoo examples come from patients he examined. The other timelines draw on first-person accounts, including a parent helping her daughter reconstruct a childhood illness. Study denominators stay with their original populations.</p><p>'+link("../../methods/#presentation","How the interviews and studies were selected")+'</p></section>')
    write(SERIES_PATH, layout(SERIES_PATH, SERIES_TITLE, SERIES_DEK, "".join(blocks)))


def home():
    url = SERIES_PATH + "/"
    hero = f'''<section class="hero"><div><p class="label">Featured research collection</p><h1>{link(url,SERIES_TITLE)}</h1>
<p class="lead">{escape(SERIES_DEK)}</p>{link(url,"Explore the collection","readbtn")}</div>
<figure><img src="assets/lung-granulomas.webp" alt="Clusters of purple-stained cells in a lung needle aspirate, seen through a microscope." width="1250" height="833">
<figcaption>Sarcoid-like granulomas in a lung sample, H&amp;E stain. {link("methods/#image","Image credit")}</figcaption></figure></section>'''
    tabs = ''.join(f'<button type="button" class="tab" data-type="{k}" aria-pressed="{str(k=="all").lower()}">{v}</button>' for k,v in [('all','All posts'),('treatments','Treatments'),('connections','Connections'),('hypotheses','Hypotheses')])
    first = "methotrexate infliximab prednisone liver-tests-and-treatment-decisions after-prednisone-is-reduced when-two-medicines-change when-one-organ-improves silica-and-inherited-susceptibility cardiac-pet-and-near-term-risk".split()
    first = [post["slug"] for post in series_posts] + first
    ordered = sorted(posts,key=lambda p:(first.index(p["slug"]) if p["slug"] in first else 200,p["title"].lower()))
    cards = []
    for p in ordered:
        terms = " ".join([p.get("drug","")]+p.get("tags",[]))
        if p.get("drug"):
            terms += " " + " ".join(aliases.get(p["slug"], []))
        category_text = p.get("drug") or CATEGORIES[p["category"]]
        cards.append(f'<article class="entry" data-type="{p["category"]}" data-terms="{escape(terms)}"><p class="label">{escape(category_text)}</p><h3 class="post-title">{link(postlink(p,""),p["title"])}</h3><p>{escape(p["dek"])}</p></article>')
    lib = f'''<section class="library" id="findings"><div class="section-head"><h2>Explore the findings</h2><span class="num" id="result-count" aria-live="polite">{len(posts)} posts</span></div>
<div class="tools" hidden><div class="tabs" role="group" aria-label="Filter posts by category">{tabs}</div><label class="search"><i class="glass" aria-hidden="true"></i><span class="sr">Search by drug or topic</span><input id="search" type="search" placeholder="Search drug or topic"></label></div>
<div class="library-grid">{"".join(cards)}</div><p class="no-hits" id="empty" hidden>No matching posts. Try another drug or a broader topic.</p><button class="more" type="button" id="more" hidden>Show more posts</button></section>'''
    charts = '<section class="charts-home"><div class="section-head"><h2>Explore the charts</h2></div>'+atlas('./')+'</section>'
    write("",layout("","Sarcoidosis Fieldnotes","Independent research notes on sarcoidosis, connecting patient accounts on Sarc Fighter with clinical studies.",hero+lib+charts,True))


aliases = {"adalimumab":["Humira"],"infliximab":["Remicade","Inflectra"],"mycophenolate":["CellCept"],"azathioprine":["Imuran"],"methylprednisolone":["Medrol"],"hydroxychloroquine":["Plaquenil"],"leflunomide":["Arava"],"ivig":["IVIG"]}
posts = []
for group in CATEGORIES:
    for item in load(group):
        assert re.fullmatch(r"[a-z0-9-]+",item["slug"]),item["slug"]
        posts.append({**item,"category":group})
series_posts = [{**p, "category":"connections", "series":"first-signs"} for p in load("first-signs")]
posts.extend(series_posts)
assert len({p["slug"] for p in posts}) == len(posts)
accounts=load("patient-accounts")
story_data = load("patient-stories")
story_by_name = {s["name"]: s for s in story_data["stories"]}
stories_by_slug = {s["slug"]: s for s in story_data["stories"]}
post_titles = {p["slug"]: p["title"] for p in posts}
patterns = load("patient-patterns")
patterns_by_patient, patterns_by_post = patient_patterns.index(patterns, story_data, post_titles)
graph = patient_stories.render(story_data, load("patient-connections"), post_titles, patterns_by_patient)
write(patient_stories.PATH, layout(patient_stories.PATH, patient_stories.TITLE, patient_stories.DESCRIPTION, graph))
write("patterns", layout("patterns", "Shared patterns", "Browse shared experiences by patient, symptom, diagnosis or treatment.",
                         patient_patterns.directory(patterns, stories_by_slug)))
for pattern in patterns:
    path = "patterns/" + pattern["id"]
    body = patient_patterns.detail(pattern, stories_by_slug, story_data["episodes"], post_titles,
                                   patient_stories.recording, patient_stories.PATTERN_STAGE_NAMES)
    write(path, layout(path, pattern["title"], pattern["question"], body))
for post in posts:
    article(post)
first_signs_collection()
home()
charts_body='<header class="intro-head"><p class="label">Evidence library</p><h1 class="page-title">The charts</h1><p class="deck">Follow a patient’s experience to the recording, or compare trial groups on the outcome each study measured.</p></header><section class="method">'+atlas('../')+'</section>'
write("charts",layout("charts","The charts","Patient reports, side effects and clinical trial results in sarcoidosis.",charts_body))
methods = f'''<header class="intro-head"><p class="label">About the publication</p><h1 class="page-title">Sources and methods</h1><p class="deck">Sarcoidosis Fieldnotes is an independent collection of research articles drawing on public patient interviews and primary studies.</p></header><div class="method prose">
<h2>How the interviews were read</h2><p>A keyword search covered 181 public transcript entries in the Sarc Fighter archive. Medication names, brands, symptoms and terms for improvement, side effects and stopping treatment identified candidate passages. The surrounding dialogue was checked to identify the speaker, the treatment, the organ involved and what changed. The archive uses automatic transcription. Episode links let readers listen for themselves.</p>
<p>The response chart draws on 50 patient–treatment–site accounts from 31 speakers. The side-effect chart draws on 46 patient–medication accounts from 33 speakers. The samples overlap. A returning guest or the host counts once per drug and organ for response, and once per drug and effect group for side effects. Multiple medications introduced together stay together when the speaker could not distinguish their effects.</p>
<p>Participants chose what to discuss. The number of people who took a medication without mentioning an outcome is unknown. Counts describe the selected interviews. They cannot estimate a response rate or side-effect risk, or establish that a drug caused a change. {link(ARCHIVE,"Search the archive")}</p>
<h2 id="presentation">How exposure and first-symptom accounts were selected</h2><p>A separate search of the same 181 entries used terms for work and environmental exposures, first symptoms, individual organs, imaging and biopsies. Candidate passages were reviewed in context for who was speaking and in what order events occurred. Repeat interviews and two relatives describing one illness counted as one history. A clinician’s observations from practice are identified separately. Similar words in two transcripts alone were insufficient to establish a connection.</p><p>Posts in this collection pair specific histories with original studies that address the same exposure or clinical finding. Support for an exposure association in workers, a finding in a specialty clinic and an explanation proposed by a guest each answer different questions. These are selected, retrospective accounts. Unknown exposures stay unknown, and a symptom, an imaging finding and a tissue diagnosis are identified separately wherever the source allows. {link("../"+SERIES_PATH+"/","Read the first signs and exposures collection")}</p>
<h2 id="story-graph">How the patient stories were assembled</h2><p>The archive’s 181 entries were screened for people describing their own illness, family members recounting a patient’s history and attributed personal accounts read on air. Returning guests are grouped under one name. A timestamp accompanies every finding. Family narrators and written accounts are identified where relevant. General examples from clinical practice are outside this collection.</p><p>First signs can include an unexpected test result. Organ findings can include suspected involvement or complications, with the speaker’s level of certainty described in the finding. The diagnosis column records what the speaker recalls, which may be a biopsy, imaging, a clinician’s assessment or only the fact of diagnosis. A reported exposure may precede or follow symptoms. Missing information is left open. {link("../" + patient_stories.PATH + "/", "Explore the patient stories")}</p>
<h2 id="medication-histories">How medication histories were traced</h2><p>For each person in the explorer, the treatment accounts and the surrounding interview passages were reviewed together. Follow-up episodes supply later decisions when available. An entry requires a report that the person actually tried the treatment. Some entries cover combinations, symptom relief or treatment of a complication. The passage identifies the purpose where known. A drug discussed in general or proposed for the future does not count as a trial.</p><p>Each observation links to the speaker’s account of the response, side effect or treatment decision. An imaging change, a symptom change and a change in daily activity are described in the speaker’s terms. A stop is attributed to side effects when the account connects the two, including decisions with more than one reason. Interruptions, restarts and decisions to decline another course are identified separately. If someone reports a side effect without saying what happened next, the decision remains open. These are selected accounts, so the number of entries cannot estimate how often a medication works or causes harm.</p>
<h2 id="shared-patterns">How shared patterns were selected</h2><p>All {len(story_data["stories"])} patient charts were reviewed for recurring experiences. Each group starts with a specific question and includes at least three people whose accounts speak to it. For each person, the comparison links to one chart finding and the relevant podcast passages. One person can appear in different groups through different parts of their story. The preview beside a finding shows the first two other patients in the group’s published order. The full pattern page includes every account and its episode passages.</p><p>The counts describe the selected interviews. A missing detail can reflect what the conversation covered. An exposure may be something someone encountered directly or an explanation they recall someone suggesting. Medication comparisons preserve what the speaker reported about changes in symptoms, monitoring and treatment decisions. These accounts alone cannot establish causes, frequency or comparative treatment effectiveness. {link("../patterns/", "Browse shared patterns")}</p>
<h2>How studies were compared</h2><p>Treatment posts identify the population, comparator, outcome and follow-up when these are available. Evidence from randomized trials, uncontrolled cohorts, single cases and sponsor announcements carries different uncertainty. A lung-function measurement and a person’s ability to get through a workday can move differently. A trial comparison belongs to its own patient group and outcome.</p>
<h2>How to read the research questions</h2><p>Data connections bring together observations from different accounts or studies. Hypothesis posts give a proposed explanation, a way to test it and outcomes that would weaken it. The site offers research context for discussion with a clinician.</p>
<h2 id="image">Image and publication credits</h2><p>The cover micrograph shows sarcoid-like granulomas in a lung fine-needle aspirate. Nephron made the original photograph. The resized WebP and display crop are offered under the same license. {link(IMAGE_CREDIT,"Original image on Wikimedia Commons")} · {link("https://creativecommons.org/licenses/by-sa/3.0/","CC BY-SA 3.0")}</p>
<p>Patient accounts come from John Carlin’s Sarc Fighter podcast. Each post links to the public recording or study it discusses. This independent publication was prepared with AI assistance. The interview summaries have not been verified against clinical records.</p><p>Collection prepared 1 December 2026. {link("https://github.com/stevemurr/sarcoidosis-fieldnotes","Publication source")}</p></div>'''
write("methods",layout("methods","Sources and methods","How patient accounts, treatment evidence and research hypotheses were selected.",methods))
for slug, title, desc in CHARTS:
    f=DOCS/"charts"/slug/"index.html"
    text=f.read_text()
    back='<div id="journal-return" style="padding:12px 5%;font:16px/1.4 system-ui;background:#f3f1eb;color:#282c26"><a style="color:inherit" href="../../">Sarcoidosis Fieldnotes</a> &nbsp; / &nbsp; <a style="color:inherit" href="../">All charts</a> &nbsp; / &nbsp; <a style="color:inherit" href="../../patterns/">Shared patterns</a></div>'
    if 'id="journal-return"' not in text:
        text=re.sub(r'<main\b',back+'<main',text,count=1)
    else:
        text=re.sub(r'<div id="journal-return"[^>]*>.*?</div>',lambda _:back,text,count=1,flags=re.S)
    f.write_text(text)
urls=["","charts/","patterns/","methods/",SERIES_PATH+"/",patient_stories.PATH+"/"]+["patterns/"+g["id"]+"/" for g in patterns]+["charts/"+c[0]+"/" for c in CHARTS]+["posts/"+p["slug"]+"/" for p in posts]
sitemap=ET.Element("urlset",xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
for url in urls:
    ET.SubElement(ET.SubElement(sitemap,"url"),"loc").text=BASE+url
ET.ElementTree(sitemap).write(DOCS/"sitemap.xml",encoding="utf-8",xml_declaration=True)
print(dict(Counter(p["category"] for p in posts)))
