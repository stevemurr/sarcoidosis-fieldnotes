"""Render the patient story graph as progressively enhanced, source-linked HTML."""
from collections import defaultdict
from html import escape
import re
import patient_patterns

PATH = "charts/patient-stories"
TITLE = "Patient story explorer"
DESCRIPTION = "Follow a Sarc Fighter patient’s story from early symptoms through diagnosis and treatment. Hear which medications they tried, what changed and why they continued or stopped."
STAGES = (
    ("symptoms", "First signs", "The first sign is unclear in this account."),
    ("diagnosis", "Path to diagnosis", "The diagnostic workup is unspecified here."),
    ("organs", "Organ findings", "The affected organs are unspecified here."),
    ("exposure", "Exposures & prior events", "No exposure or prior event described here."),
)
PATTERN_STAGE_NAMES = {stage: label for stage, label, _ in STAGES}
PATTERN_STAGE_NAMES["med"] = "Medication history"
ARCHIVE = "https://stevemurr.github.io/sarc-fighter/"
TREATMENT_STATUS = {
    "side-effect": "Stopped because of side effects",
    "other": "Stopped or switched",
    "unclear": "Decision or reason unclear",
    "continued": "Continued at the time described",
    "dose-change": "Dose or schedule changed",
    "paused": "Treatment interrupted",
    "paused-side-effect": "Interrupted because of side effects",
    "declined-restart": "Declined another course",
    "regimen-change": "Regimen changed",
    "course-ended": "Course ended",
    "not-reported": "",
}


def episode_label(episode):
    number = re.match(r"Episode\s*(\d+[a-z]?)", episode["title"], re.I)
    return "Episode " + number[1] if number else episode["title"].split("|")[-1].strip()


def time_label(seconds):
    minutes, seconds = divmod(seconds, 60)
    return f"{minutes}:{seconds:02d}"


def recording(key, episodes, second=0, timestamp=False):
    episode = episodes[key]
    label = episode_label(episode)
    if timestamp:
        label += " · " + time_label(second)
    url = f'{ARCHIVE}#ep={key}&amp;t={second}'
    return f'<a href="{url}" title="{escape(episode["title"])}">{escape(label)}</a>'


def validate(data):
    slugs = set()
    for story in data["stories"]:
        slug = story["slug"]
        assert re.fullmatch(r"[a-z0-9-]+", slug) and slug not in slugs, slug
        slugs.add(slug)
        assert story["name"] and story["episodes"] and set(story["stages"]) == {s[0] for s in STAGES}, slug
        assert all(key in data["episodes"] for key in story["episodes"]), slug
        claims = []
        for nodes in story["stages"].values():
            for node in nodes:
                assert node["label"] and node["detail"], slug
                claims.append(node)
        if overview := story.get("overview"):
            steps = {f"{stage}-{i}" for stage, nodes in story["stages"].items() for i in range(1, len(nodes) + 1)}
            assert overview["step"] in steps and overview["text"].strip(), slug
            assert all(overview["text"] != node["detail"] for node in claims), slug
            claims.append(overview)
        courses = story["medications"]
        if story.get("medication_note"):
            assert not courses and story["medication_note"]["text"], slug
            claims.append(story["medication_note"])
        assert len({c["id"] for c in courses}) == len(courses), slug
        for course in courses:
            assert re.fullmatch(r"[a-z0-9-]+", course["id"]) and course["drug"], slug
            assert course["stop"] in TREATMENT_STATUS, (slug, course["drug"])
            evidence = [course["trial"], *course["benefits"], *course["harms"], *course["disposition"]]
            assert all(e["text"].strip() for e in evidence), (slug, course["drug"])
            if course["stop"] in {"side-effect", "paused-side-effect"}:
                assert course["disposition"] and course["harms"], (slug, course["drug"])
            if course["stop"] not in ("not-reported", "unclear"):
                assert course["disposition"], (slug, course["drug"])
            claims.extend(evidence)
        for claim in claims:
            assert claim["refs"], slug
            for ref in claim["refs"]:
                assert ref["id"] in story["episodes"], (slug, ref)
                assert isinstance(ref["t"], int) and 0 <= ref["t"] <= data["episodes"][ref["id"]]["duration"], (slug, ref)
    assert "dan-frank" in slugs


def treatment_evidence(claim, episodes):
    links = " ".join(recording(r["id"], episodes, r["t"], True) for r in claim["refs"])
    return f'<p class="course-claim">{escape(claim["text"])}</p><div class="recordings">{links}</div>'


def connection_views(data, pairs, post_titles):
    stories = {s["slug"]: s for s in data["stories"]}
    cards = defaultdict(list)
    jumps = defaultdict(list)
    seen = set()
    for pair in pairs:
        key = pair["id"]
        assert re.fullmatch(r"[a-z0-9-]+", key) and key not in seen, key
        seen.add(key)
        ends = pair["ends"]
        assert pair["title"] and len(ends) == 2 and ends[0]["patient"] != ends[1]["patient"], key
        sides = []
        for end in ends:
            slug, step = end["patient"], end["step"]
            story = stories[slug]
            steps = {"med-" + c["id"] for c in story["medications"]}
            steps.update(f"{stage}-{i}" for stage, nodes in story["stages"].items() for i in range(1, len(nodes) + 1))
            assert step in steps and end["text"] and end["refs"], (key, slug, step)
            for ref in end["refs"]:
                assert ref["id"] in story["episodes"] and type(ref["t"]) is int, (key, ref)
                assert 0 <= ref["t"] <= data["episodes"][ref["id"]]["duration"], (key, ref)
            links = " ".join(recording(r["id"], data["episodes"], r["t"], True) for r in end["refs"])
            name = escape(story["name"])
            url = f'?patient={slug}&amp;step={step}#{slug}-{step}'
            sides.append(
                f'<div class="connection-side"><h5>{name}</h5><p>{escape(end["text"])}</p>'
                f'<div class="recordings">{links}</div>'
                f'<a class="connection-finding" href="{url}">Open {name}’s finding</a></div>'
            )
        reading = ""
        if pair.get("reading"):
            post = pair["reading"]
            reading = f'<p class="connection-reading">Related reading · <a href="../../posts/{post}/">{escape(post_titles[post])}</a></p>'
        note = f'<p class="connection-reading">{escape(pair["note"])}</p>' if pair.get("note") else ""
        for i, end in enumerate(ends):
            slug, step = end["patient"], end["step"]
            other = stories[ends[1 - i]["patient"]]
            anchor = f'connection-{slug}-{key}'
            url = f'?patient={slug}&amp;step={step}#{anchor}'
            jumps[slug, step].append(f'<a class="connection-jump" href="{url}">Compare with {escape(other["name"])}’s experience</a>')
            cards[slug].append(
                f'<article class="connection-card" id="{anchor}" tabindex="-1" aria-labelledby="title-{anchor}">'
                f'<h4 id="title-{anchor}">{escape(pair["title"])}</h4>'
                f'<div class="connection-sides">{sides[i]}{sides[1 - i]}</div>{note}{reading}</article>'
            )
    return cards, jumps


def finding_links(links):
    return '<div class="finding-connections">' + ''.join(links) + '</div>' if links else ''


def course_glance(course):
    status = course["stop"]
    side_effect_stop = status in {"side-effect", "paused-side-effect"}
    changes = course["benefits"]
    if not changes and not side_effect_stop:
        changes = course["harms"]
    response = " ".join(claim.get("short", claim["text"]) for claim in changes)
    decisions = course["disposition"]
    if decisions and (side_effect_stop or status == "not-reported" or any("short" in claim for claim in decisions)):
        decision = " ".join(claim.get("short", claim["text"]) for claim in decisions)
    else:
        decision = TREATMENT_STATUS[status]
    parts = [f'<span class="{kind}">{escape(text)}</span>'
             for kind, text in (("course-response", response), ("course-status", decision)) if text]
    content = " ".join(parts) or "Outcome not described"
    return f'<span class="course-at-a-glance">{content}</span>'


def treatment_path(story, episodes, jumps, pattern_jumps, panels):
    courses = story["medications"]
    slug = story["slug"]
    parts = [f'<section class="treatment-path" id="treatment-{slug}"><h3>Medication history</h3>']
    if not courses:
        if story.get("medication_note"):
            parts.append(treatment_evidence(story["medication_note"], episodes))
        else:
            parts.append('<p class="missing">The reviewed passages do not identify a medication this person tried for sarcoidosis or a related complication.</p>')
    else:
        for course in courses:
            step = "med-" + course["id"]
            anchor = f'{slug}-{step}'
            status = course["stop"]
            has_pattern = bool(pattern_jumps.get(step))
            marker = '<span class="detail-marker" aria-hidden="true"></span>' if has_pattern else ''
            classes = "event course has-pattern" if has_pattern else "event course"
            parts.append(f'<details class="{classes}" data-stage="med" data-step="{step}" data-stop="{status}" data-status-label="{escape(TREATMENT_STATUS[status])}"><summary><span class="course-drug">{marker}{escape(course["drug"])}</span> {course_glance(course)}</summary><div class="course-detail" id="{anchor}">')
            parts.append(f'<p class="course-person"><a href="#story-{slug}">{escape(story["name"])}</a></p>')
            parts.append(treatment_evidence(course["trial"], episodes))
            parts.append('<div class="course-outcomes">')
            for key, label, missing in (
                ("benefits", "What changed", "Response was not described for this medication."),
                ("harms", "Side effects", "No side effect was described for this medication."),
                ("disposition", "What happened next", "The account leaves the treatment decision open."),
            ):
                claims = "".join(treatment_evidence(c, episodes) for c in course[key])
                content = claims or f'<p class="course-gap">{missing}</p>'
                parts.append(f'<section><h4>{label}</h4>{content}</section>')
            links = [*jumps.get((slug, step), ()), *pattern_jumps.get(step, ())]
            parts.append(f'</div>{finding_links(links)}{patient_patterns.collection(panels.get(step))}<a class="course-link" href="?patient={slug}&amp;step={step}#{anchor}">Link to this medication account</a></div></details>')
    parts.append('</section>')
    return "".join(parts)


def story_card(story, episodes, comparisons, jumps, memberships):
    slug = story["slug"]
    name = escape(story["name"])
    step_labels = {f"{stage}-{i}": node["label"]
                   for stage, nodes in story["stages"].items() for i, node in enumerate(nodes, 1)}
    step_labels.update({"med-" + course["id"]: course["drug"] for course in story["medications"]})
    directory, pattern_jumps, panels = patient_patterns.chart_parts(slug, memberships, PATTERN_STAGE_NAMES, step_labels)
    overview = story.get("overview")
    synopsis = ""
    if overview:
        synopsis = (f'<div class="story-overview"><p>{escape(overview["text"])}</p><div class="recordings">'
                    + " ".join(recording(r["id"], episodes, r["t"], True) for r in overview["refs"]) + '</div></div>')
    default_step = overview["step"] if overview else next(
        (stage + "-1" for stage, _, _ in STAGES if story["stages"][stage]), "")
    columns = []
    for stage, heading, missing in STAGES:
        blocks = []
        for i, node in enumerate(story["stages"][stage], 1):
            refs = " ".join(recording(r["id"], episodes, r["t"], True) for r in node["refs"])
            context = f'<small class="context-type">{escape(node["context"])}</small>' if node.get("context") else ""
            step = f"{stage}-{i}"
            comparisons_here = finding_links([*jumps.get((slug, step), ()), *pattern_jumps.get(step, ())])
            has_pattern = bool(pattern_jumps.get(step))
            marker = '<span class="detail-marker" aria-hidden="true"></span>' if has_pattern else ""
            blocks.append(f'''<details class="event{' has-pattern' if has_pattern else ''}" data-stage="{stage}" data-step="{step}">
<summary>{context}{marker}{escape(node["label"])}</summary><div class="evidence" id="{slug}-{step}"><p>{escape(node["detail"])}</p>
<div class="recordings" aria-label="Passages in the podcast">{refs}</div>{comparisons_here}{patient_patterns.collection(panels.get(step))}</div></details>''')
        empty = "" if blocks else " gap"
        contents = "".join(blocks) or f'<p class="missing">{missing}</p>'
        columns.append(f'<li class="stage {stage}{empty}"><h3>{escape(heading)}</h3>{contents}</li>')
    episode_links = " ".join(recording(e, episodes) for e in story["episodes"])
    narrator = f'<p class="narrator">{escape(story["narrator"])}</p>' if story.get("narrator") else ''
    reported = str(bool(story["stages"]["exposure"])).lower()
    count_link = ""
    connections = ""
    if comparisons:
        section = "connections-" + slug
        count_link = f'<a class="connection-jump" href="?patient={slug}#{section}">Connections ({len(comparisons)})</a>'
        connections = f'<section class="story-connections" id="{section}" tabindex="-1" aria-labelledby="title-{section}"><h3 id="title-{section}">Connections in {name}’s story</h3>{"".join(comparisons)}</section>'
    return f'''<details class="story-card" id="{slug}" data-context="{reported}" data-name="{name}" data-default-step="{default_step}"{' open' if slug == 'dan-frank' else ''}>
<summary class="person-summary">{name}</summary><div class="story-body">
<header class="story-head"><div><h2 id="story-{slug}">{name}</h2>{narrator}</div>
<div class="story-sharing"><noscript><a class="treatment-jump" href="#treatment-{slug}">Medication history</a></noscript>{count_link}<a class="permalink" href="?patient={slug}#story-{slug}">Link to this story</a></div></header>
{directory}{synopsis}
<div class="chart-tabs story-tabs" role="tablist" aria-label="Sections of {name}’s story" hidden>
<button type="button" id="story-tab-{slug}" class="story-tab" role="tab" data-view="story" aria-selected="true" aria-controls="story-details-{slug}" tabindex="0">Story details</button>
<button type="button" id="meds-tab-{slug}" class="story-tab" role="tab" data-view="meds" aria-selected="false" aria-controls="medications-{slug}" tabindex="-1">Medications ({len(story["medications"])})</button></div>
<section class="story-panel" role="tabpanel" data-view="story" id="story-details-{slug}" aria-labelledby="story-tab-{slug}" tabindex="0">
<noscript><h3>Story details</h3></noscript>
<ol class="pathway" aria-label="Details in {name}’s account">{"".join(columns)}</ol></section>
<div class="story-panel" role="tabpanel" data-view="meds" id="medications-{slug}" aria-labelledby="meds-tab-{slug}" tabindex="0">
{treatment_path(story, episodes, jumps, pattern_jumps, panels)}</div>
{connections}
<div class="recording-foot"><span>Full episodes</span><div class="recordings">{episode_links}</div></div>
</div></details>'''


def callout(back):
    return f'<p class="story-invite"><a href="{back}{PATH}/">Explore the patient story graph <span aria-hidden="true">→</span></a> · <a href="{back}patterns/">Browse shared patterns</a></p>'


def render(data, pairs, post_titles, by_patient):
    validate(data)
    stories = data["stories"]
    episodes = data["episodes"]
    people_with_medications = sum(bool(s["medications"]) for s in stories)
    total_courses = sum(len(s["medications"]) for s in stories)
    comparisons, jumps = connection_views(data, pairs, post_titles)
    cards = "".join(story_card(s, episodes, comparisons.get(s["slug"]), jumps, by_patient.get(s["slug"], ())) for s in stories)
    return f'''<header class="story-intro"><div><p class="label"><a href="../">Evidence library</a> / Interactive graph</p>
<h1 class="page-title">{TITLE}</h1><p class="deck">Follow one person from their first symptoms through diagnosis and treatment, or <a href="../../patterns/">browse shared patterns across patient stories</a>.</p></div>
<div class="story-stats"><span><b>{len(stories)}</b> patient stories</span><span><b>{len(episodes)}</b> recordings</span></div></header>
<div id="story-browser">
<div id="story-controls" class="story-controls" hidden>
<label class="find-story">Find a story<input type="search" id="story-search" placeholder="Name, medication, organ or symptom"></label>
<label class="pick-story">Choose a person<select id="story-picker"></select></label>
<label class="pick-story">Treatment filter<select id="treatment-filter"><option value="all">All stories</option><option value="tried">Medication tried</option><option value="side-effect">Stopped because of side effects</option><option value="paused-side-effect">Interrupted because of side effects</option><option value="paused">Any treatment interruption</option></select></label>
<div class="story-checks"><label class="context-only"><input type="checkbox" id="context-only"> With an exposure or prior event</label>
<label class="context-only"><input type="checkbox" id="connections-only"> With connections to other stories</label></div></div>
<div id="results-bar" class="results-bar" hidden><span id="story-count" role="status"></span><span class="story-paging"><button id="story-prev" type="button">← Previous</button><button id="story-next" type="button">Next →</button></span></div>
<p id="no-stories" hidden>No stories match these filters. <button type="button" id="reset-stories">Show all stories</button></p>
<noscript><p>Open a name to explore that person’s story. Each finding expands to show the account and its sources.</p></noscript>
<div id="story-cards">{cards}</div></div>
<section class="graph-method"><h2>Reading the chart</h2><p>Details are grouped by topic. Their order in the interview and in the person’s life may differ. Some organ findings came after diagnosis. An incidental test finding may be the first sign someone recalls. A gap means the cited account leaves a question open.</p>
<p>The explorer includes {total_courses} medication accounts from {people_with_medications} of the {len(stories)} patient stories. Some describe combinations or drugs used to manage symptoms or complications. When drugs changed together, the account explains which effects are uncertain. A missing side-effect report leaves tolerability unknown. These selected stories cannot establish response rates. <a href="../../methods/#medication-histories">How medication histories were traced</a></p>
<p>Connections pair specific moments from two accounts. Each comparison links to both speakers’ passages. The interviews describe what happened to those people and can leave the reason for a difference open.</p></section>
<script defer src="../../assets/patient-stories.js?v=7"></script>'''
