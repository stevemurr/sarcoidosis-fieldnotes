"""Render the patient story graph as progressively enhanced, source-linked HTML."""
from html import escape
import re

PATH = "charts/patient-stories"
TITLE = "Patient story explorer"
DESCRIPTION = "Follow one person’s account from recalled exposures and early symptoms to organ findings and diagnosis. Open any finding to hear the passage in their own story."
STAGES = (
    ("exposure", "Exposures & prior events", "No exposure or prior event described here."),
    ("symptoms", "First signs", "The first sign is unclear in this account."),
    ("organs", "Organ findings", "The affected organs are unspecified here."),
    ("diagnosis", "Path to diagnosis", "The diagnostic workup is unspecified here."),
)
ARCHIVE = "https://stevemurr.github.io/sarc-fighter/"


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
        for nodes in story["stages"].values():
            for node in nodes:
                assert node["label"] and node["detail"] and node["refs"], slug
                for ref in node["refs"]:
                    assert ref["id"] in story["episodes"], (slug, ref)
                    assert isinstance(ref["t"], int) and 0 <= ref["t"] <= data["episodes"][ref["id"]]["duration"], (slug, ref)
    assert "dan-frank" in slugs


def story_card(story, episodes):
    slug = story["slug"]
    name = escape(story["name"])
    columns = []
    for stage, heading, missing in STAGES:
        blocks = []
        for i, node in enumerate(story["stages"][stage], 1):
            refs = " ".join(recording(r["id"], episodes, r["t"], True) for r in node["refs"])
            context = f'<small class="context-type">{escape(node["context"])}</small>' if node.get("context") else ""
            blocks.append(f'''<details class="event" data-step="{stage}-{i}">
<summary>{context}{escape(node["label"])}</summary><div class="evidence"><p>{escape(node["detail"])}</p>
<div class="recordings" aria-label="Passages in the podcast">{refs}</div></div></details>''')
        empty = "" if blocks else " gap"
        contents = "".join(blocks) or f'<p class="missing">{missing}</p>'
        columns.append(f'<li class="stage {stage}{empty}"><h3>{escape(heading)}</h3>{contents}</li>')
    episode_links = " ".join(recording(e, episodes) for e in story["episodes"])
    narrator = f'<p class="narrator">{escape(story["narrator"])}</p>' if story.get("narrator") else ''
    reported = str(bool(story["stages"]["exposure"])).lower()
    return f'''<details class="story-card" id="{slug}" data-context="{reported}" data-name="{name}"{' open' if slug == 'dan-frank' else ''}>
<summary class="person-summary">{name}</summary><div class="story-body">
<header class="story-head"><div><h2 id="story-{slug}">{name}</h2>{narrator}</div>
<div class="story-sharing"><a class="permalink" href="?patient={slug}#story-{slug}">Link to this story</a></div></header>
<p class="path-caption">Findings are grouped by topic. Their order in the interview and in the person’s life may differ.</p>
<ol class="pathway" aria-label="Findings in {name}’s account">{"".join(columns)}</ol>
<div class="recording-foot"><span>Full episodes</span><div class="recordings">{episode_links}</div></div>
</div></details>'''


def callout(back):
    return f'<p class="story-invite"><a href="{back}{PATH}/">Explore the patient story graph <span aria-hidden="true">→</span></a></p>'


def render(data):
    validate(data)
    stories = data["stories"]
    episodes = data["episodes"]
    cards = "".join(story_card(s, episodes) for s in stories)
    return f'''<header class="story-intro"><div><p class="label"><a href="../">Evidence library</a> / Interactive graph</p>
<h1 class="page-title">{TITLE}</h1><p class="deck">Follow a person’s account from their first clues to a diagnosis. Select any finding to read what they recalled and hear the passage on <i>Sarc Fighter</i>.</p></div>
<div class="story-stats"><span><b>{len(stories)}</b> patient stories</span><span><b>{len(episodes)}</b> recordings</span></div></header>
<div id="story-browser">
<div id="story-controls" class="story-controls" hidden>
<label class="find-story">Find a story<input type="search" id="story-search" placeholder="Search a name, symptom, exposure or test"></label>
<label class="pick-story">Choose a person<select id="story-picker"></select></label>
<label class="context-only"><input type="checkbox" id="context-only"> With an exposure or prior event</label></div>
<div id="results-bar" class="results-bar" hidden><span id="story-count" role="status"></span><span class="story-paging"><button id="story-prev" type="button">← Previous</button><button id="story-next" type="button">Next →</button></span></div>
<p id="no-stories" hidden>No stories match these filters. <button type="button" id="reset-stories">Show all stories</button></p>
<noscript><p>Open a name to explore that person’s story. Each finding expands to show the account and its sources.</p></noscript>
<div id="story-cards">{cards}</div></div>
<section class="graph-method"><h2>Reading the graph</h2><p>The line connects parts of one person’s story. It does not establish a cause or a fixed sequence. Some organ findings came after diagnosis. An incidental test finding may be the first sign someone recalls. A gap means the cited account leaves a question open.</p>
<p>These selected public interviews and family accounts describe individual experiences. The number of stories that mention an exposure, organ or test cannot tell us how common it is. <a href="../../methods/#story-graph">How the stories were assembled</a></p></section>
<script defer src="../../assets/patient-stories.js"></script>'''
