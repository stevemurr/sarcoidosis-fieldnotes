"""Build topic pages and lightweight entry points for shared patient experiences."""
from collections import Counter, defaultdict
from html import escape
import re

PATH = "patterns"
TOPICS = ("First signs", "Diagnosis", "Organ findings", "Treatment", "Exposure history")


def index(groups, data, post_titles):
    stories = {s["slug"]: s for s in data["stories"]}
    by_patient = defaultdict(list)
    by_post = defaultdict(list)
    ids = set()
    for g in groups:
        key = g["id"]
        assert re.fullmatch(r"[a-z0-9-]+", key) and key not in ids, key
        ids.add(key)
        assert all(g[field].strip() for field in ("title", "short", "question")), key
        assert g["topic"] in TOPICS, key
        members = g["people"]
        assert len({m["slug"] for m in members}) == len(members) >= 3, key
        for m in members:
            story = stories[m["slug"]]
            steps = {"med-" + c["id"] for c in story["medications"]}
            steps.update(f"{stage}-{i}" for stage, nodes in story["stages"].items() for i in range(1, len(nodes) + 1))
            assert m["step"] in steps and m["summary"].strip() and m["refs"], (key, m)
            for r in m["refs"]:
                assert r["id"] in story["episodes"] and type(r["t"]) is int, (key, r)
                assert 0 <= r["t"] <= data["episodes"][r["id"]]["duration"], (key, r)
            by_patient[m["slug"]].append((g, m))
        for post in g["posts"]:
            assert post in post_titles, (key, post)
            by_post[post].append(g)
    return by_patient, by_post


def chart_parts(slug, memberships):
    """Each chart carries links and placement only. The group page owns its evidence."""
    menu_links, jumps, panels = [], defaultdict(list), defaultdict(list)
    if not memberships:
        return '<a class="permalink-patterns" href="../../patterns/">Browse shared patterns</a>', "", jumps, panels
    step_counts = Counter(m["step"] for _, m in memberships)
    for g, m in memberships:
        key, step = g["id"], m["step"]
        anchor = f"pattern-{slug}-{key}"
        page = f"../../{PATH}/{key}/"
        label = escape(g["short"])
        count = len(g["people"])
        attrs = f'class="pattern-jump" href="{page}#member-{slug}" aria-controls="{anchor}" data-pattern="{key}"'
        menu_links.append(f'<a {attrs}>{label} · {count} stories</a>')
        finding = f'Compare {count} stories' if step_counts[step] == 1 else f'{label} · {count} stories'
        jumps[step].append(f'<a {attrs} aria-label="Compare {count} stories · {label}">{finding}</a>')
        panels[step].append(
            f'<article class="pattern-card connection-card" id="{anchor}" data-pattern="{key}" data-step="{step}" '
            f'tabindex="-1" aria-label="{escape(g["title"])}">'
            f'<a class="pattern-page" href="{page}#member-{slug}">Read the shared pattern · {label}</a></article>'
        )
    menu_id = f"pattern-menu-{slug}"
    toggle = f'<button type="button" class="pattern-menu-toggle" aria-controls="{menu_id}" aria-expanded="false">Shared patterns ({len(menu_links)})</button>'
    menu = f'<div class="pattern-menu" id="{menu_id}">{"".join(menu_links)}</div>'
    return toggle, menu, jumps, panels


def collection(cards):
    return '<div class="pattern-collection">' + ''.join(cards) + '</div>' if cards else ''


def topic_anchor(topic):
    return topic.lower().replace(" ", "-")


def directory(groups, stories):
    shared_people = {m["slug"] for g in groups for m in g["people"]}
    topics = [topic for topic in TOPICS if any(g["topic"] == topic for g in groups)]
    section_links = ''.join(f'<a href="#{topic_anchor(t)}">{escape(t)}</a>' for t in topics)
    intro = (f'<header class="intro-head"><p class="label">Patient stories</p><h1 class="page-title">Shared patterns</h1>'
             f'<p class="deck">Explore questions that came up in several Sarc Fighter interviews. '
             f'Each comparison links to the finding in each person’s chart and the moment they described it.</p></header>'
             f'<div class="pattern-tools"><label hidden>Find a pattern or a person<input type="search" id="pattern-search" '
             f'placeholder="Patient name, symptom, test or medication"></label>'
             f'<nav aria-label="Browse shared patterns by topic">{section_links}</nav></div>'
             f'<p id="pattern-count" role="status">{len(groups)} patterns across {len(shared_people)} patient charts</p>')
    sections = []
    for topic in topics:
        entries = []
        for g in groups:
            if g["topic"] != topic:
                continue
            terms = [g["short"], topic, *g["posts"]]
            for m in g["people"]:
                story = stories[m["slug"]]
                terms.extend([story["name"], m["summary"]])
                if m["step"].startswith("med-"):
                    terms.append(next(c["drug"] for c in story["medications"] if "med-" + c["id"] == m["step"]))
            keywords = ' '.join(dict.fromkeys(' '.join(terms).lower().split()))
            entries.append(
                f'<article class="entry" data-terms="{escape(keywords)}"><h3 class="post-title">'
                f'<a href="{g["id"]}/">{escape(g["title"])}</a></h3><p>{escape(g["question"])}</p>'
                f'<p class="pattern-number">{len(g["people"])} patient stories</p></article>'
            )
        sections.append(f'<section class="pattern-topic" id="{topic_anchor(topic)}"><div class="section-head"><h2>{topic}</h2></div>'
                        f'<div class="library-grid">{"".join(entries)}</div></section>')
    return intro + ''.join(sections) + '<p class="story-invite"><a href="../methods/#shared-patterns">How the comparisons were selected</a></p><script defer src="../assets/pattern-directory.js"></script>'


def detail(g, stories, episodes, post_titles, recording):
    rows = []
    for m in g["people"]:
        slug, step = m["slug"], m["step"]
        name = escape(stories[slug]["name"])
        refs = ' '.join(recording(r["id"], episodes, r["t"], True) for r in m["refs"])
        chart_url = f'../../charts/patient-stories/?patient={slug}&amp;step={step}#{slug}-{step}'
        rows.append(f'<li class="pattern-member" id="member-{slug}" data-patient="{slug}">'
                    f'<div><strong>{name}</strong></div><p>{escape(m["summary"])}</p>'
                    f'<div class="panel-actions"><div class="recordings">{refs}</div>'
                    f'<a class="pattern-peer" href="{chart_url}">Open {name}’s finding</a></div></li>')
    title, question = escape(g["title"]), escape(g["question"])
    content = (f'<section class="pattern-content" data-title="{title}"><p class="panel-question">{question}</p>'
               f'<ul class="pattern-members">{"".join(rows)}</ul></section>')
    related = ''.join(f'<li><a href="../../posts/{post}/">{escape(post_titles[post])}</a></li>' for post in g["posts"])
    reading = '<section class="pattern-reading"><h2>Related findings</h2><ul>'+related+'</ul></section>' if related else ''
    return (f'<header class="intro-head"><p class="label"><a href="../">Shared patterns</a> / '
            f'<a href="../#{topic_anchor(g["topic"])}">{escape(g["topic"])}</a></p><h1 class="page-title">{title}</h1>'
            f'<p class="deck">{len(rows)} patient stories</p></header>{content}{reading}'
            f'<p class="story-invite"><a href="../">Browse all shared patterns</a></p>')
