import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import openpyxl
import pytest

from conftest import serving

ROOT = Path(__file__).parent.parent
MON, YESTERDAY, TODAY = "2026-12-21", "2026-12-22", "2026-12-23"


def sample(entries, stars=(), projects=("Acme", "Garden", "Admin")):
    """Saved data: entries are (project, day, hours), in the order of their days."""
    colors = ["#ffb8a3", "#9fe3c0", "#cdb8ff"]
    return {
        "format": "yesterdid", "version": 1, "autos": {"day": "", "ids": []}, "settings": {},
        "projects": [{"id": f"p{i}", "name": n, "color": colors[i % 3], "star": stars.index(n) if n in stars else None,
                      "closed": False, "deleted": False} for i, n in enumerate(projects)],
        "entries": [{"id": f"e{i}", "project": f"p{projects.index(p)}", "day": d, "hours": h, "position": i, "deleted": False}
                    for i, (p, d, h) in enumerate(entries)],
    }


# ---- Adding, and keeping

def test_starts_empty_then_keeps_what_is_added(app):
    assert app.page.locator(".empty").is_visible()
    app.add("Acme")
    assert app.day(TODAY) == [("Acme", 2)]
    app.tile("Acme").locator(".name").click()
    app.reload()
    assert app.day(TODAY) == [("Acme", 2), ("Acme", 2)]
    assert app.tiles() == ["Acme"]


def test_dragging_a_project_adds_two_hours(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    app.drag(app.tile("Garden"), app.column(MON), 0.3)
    app.drag(app.tile("Admin"), app.column(TODAY), 0.3)
    assert (app.day(MON), app.day(TODAY)) == ([("Garden", 2)], [("Acme", 2), ("Admin", 2)])


def test_dragging_a_new_project_creates_it(app):
    app.page.fill("#find", "R&D <b>")
    app.drag(app.page.locator(".new"), app.column(MON), 0.3)
    assert app.day(MON) == [("R&D <b>", 2)]
    assert app.page.input_value("#find") == ""
    assert app.tiles() == ["R&D <b>"]


def test_a_day_holds_24_hours(start):
    app = start(data=sample([("Acme", TODAY, 23)]))
    app.tile("Garden").locator(".name").click()
    assert app.day(TODAY) == [("Acme", 23), ("Garden", 1)]
    app.add("Something new")
    assert app.page.locator("#message").is_visible()
    assert len(app.day(TODAY)) == 2
    assert "Something new" not in app.page.evaluate("data.projects.map(p => p.name)")


# ---- Blocks

@pytest.mark.parametrize("at, expected", [(0.9, ["Garden", "Acme"]), (0.1, ["Acme", "Garden"]), (0.5, ["Acme", "Garden", "Acme"])])
def test_where_it_is_dropped_counts(start, at, expected):
    app = start(data=sample([("Acme", TODAY, 5)]))
    app.drag(app.tile("Garden"), app.block(TODAY, "Acme"), at)
    assert app.on_screen(TODAY) == expected
    if len(expected) == 3:
        assert app.day(TODAY) == [("Acme", 2.5), ("Garden", 2), ("Acme", 2.5)]


def test_reorder_then_move_to_another_day(start):
    app = start(data=sample([("Acme", TODAY, 2), ("Garden", TODAY, 1), ("Admin", TODAY, 3), ("Acme", MON, 1)]))
    app.drag(app.block(TODAY, "Admin"), app.block(TODAY, "Acme"), 0.9)
    assert app.on_screen(TODAY) == ["Admin", "Acme", "Garden"]
    app.drag(app.block(TODAY, "Acme"), app.column(MON), 0.3)
    assert (app.on_screen(TODAY), app.on_screen(MON)) == (["Admin", "Garden"], ["Acme", "Acme"])
    app.reload()
    assert app.on_screen(TODAY) == ["Admin", "Garden"]


def test_dropping_back_in_place_changes_nothing(start):
    app = start(data=sample([("Acme", TODAY, 2), ("Garden", TODAY, 2)]))
    app.drag(app.block(TODAY, "Garden"), app.column(TODAY), 0.3)
    assert app.page.locator("#undo").is_disabled()


def test_resize_and_delete(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    box, mouse = app.block(TODAY, "Acme").locator(".grip").bounding_box(), app.page.mouse
    mouse.move(box["x"] + 40, box["y"] + 4)
    mouse.down()
    mouse.move(box["x"] + 40, box["y"] + 4 - 60, steps=6)
    mouse.up()
    assert app.day(TODAY) == [("Acme", 3.5)]
    app.settle()
    app.block(TODAY, "Acme").locator(".del").click()
    assert app.day(TODAY) == []
    assert app.page.evaluate("data.entries.length") == 1  # marked as deleted, not removed


def test_escape_cancels_a_drag(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    app.drag(app.tile("Garden"), app.column(MON), 0.3, drop=False)
    app.page.keyboard.press("Escape")
    app.page.mouse.up()
    assert app.day(MON) == []
    assert app.page.locator(".floating").count() == 0


# ---- Undo

def test_undo_goes_back_step_by_step(start):
    app = start(data=sample([("Acme", TODAY, 4)]))
    app.drag(app.tile("Garden"), app.block(TODAY, "Acme"), 0.5)
    app.block(TODAY, "Garden").locator(".del").click()
    app.settle()
    app.page.click("#undo")
    assert app.day(TODAY) == [("Acme", 2), ("Garden", 2), ("Acme", 2)]
    app.page.click("#undo")
    assert app.day(TODAY) == [("Acme", 4)]
    assert app.page.locator("#undo").is_disabled()
    app.reload()
    assert app.day(TODAY) == [("Acme", 4)]


def test_undo_covers_stars_and_new_projects(app):
    app.add("Acme")
    app.page.click(".star")
    assert app.page.get_attribute(".star", "aria-pressed") == "true"
    app.page.keyboard.press("Control+z")
    assert app.page.get_attribute(".star", "aria-pressed") == "false"
    app.page.click("#undo")
    assert app.tiles() == []


def test_undo_shows_the_day_it_changed(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    app.tile("Acme").locator(".name").click()
    app.page.click("#prev")
    app.settle()
    app.page.click("#undo")
    assert app.column(TODAY).is_visible()


def test_redo_brings_back_what_was_undone(start):
    app = start(data=sample([("Acme", TODAY, 4)]))
    split = [("Acme", 2), ("Garden", 2), ("Acme", 2)]
    app.drag(app.tile("Garden"), app.block(TODAY, "Acme"), 0.5)
    app.block(TODAY, "Garden").locator(".del").click()
    app.settle()
    assert app.page.locator("#redo").is_disabled()
    app.page.click("#undo")
    app.page.click("#undo")
    assert app.day(TODAY) == [("Acme", 4)]
    app.page.click("#redo")
    assert app.day(TODAY) == split
    app.page.click("#redo")
    assert app.day(TODAY) == [("Acme", 2), ("Acme", 2)]
    assert app.page.locator("#redo").is_disabled()
    app.page.click("#undo")
    assert app.day(TODAY) == split
    app.reload()
    assert app.day(TODAY) == split


def test_a_new_change_ends_redo(app):
    app.add("Acme")
    app.add("Garden")
    app.page.click("#undo")
    assert app.tiles() == ["Acme"]
    app.tile("Acme").locator(".name").click()
    assert app.page.locator("#redo").is_disabled()


@pytest.mark.parametrize("keys", ["Control+Shift+z", "Meta+Shift+z", "Control+y"])
def test_redo_with_the_keyboard(app, keys):
    app.add("Acme")
    app.page.locator("h1").click()
    app.page.keyboard.press("Control+z")
    assert app.tiles() == []
    app.page.keyboard.press(keys)
    assert app.day(TODAY) == [("Acme", 2)]


# ---- Projects

def test_search_shows_the_best_match_next_to_the_field(start):
    app = start(data=sample([("Admin", TODAY, 1)], projects=("Garden shed", "Réunion", "Admin", "Old garden")))
    app.page.fill("#find", "gard")
    assert app.tiles() == ["Create “gard”", "Old garden", "Garden shed"]
    app.page.fill("#find", "reunion")
    assert app.tiles() == ["Réunion"]
    app.page.press("#find", "Escape")
    assert len(app.tiles()) == 4


def test_seven_favourites_then_make_room(start):
    names = tuple(f"P{i}" for i in range(9))
    app = start(data=sample([("P8", TODAY, 1)], stars=list(names[:7]), projects=names))
    app.page.fill("#find", "P8")
    app.page.click(".star")
    assert app.page.locator("#full").is_visible()
    app.page.click("#full [data-close]")
    assert app.page.input_value("#find") == "P8"
    app.page.click(".star")
    app.page.locator(".swap", has_text="P2").click()
    assert app.tiles() == ["P0", "P1", "P8", "P3", "P4", "P5", "P6"]


def test_tiles_follow_the_days_used_not_the_hours(start):
    names = tuple(f"P{i}" for i in range(9))
    days = [f"2026-12-{d}" for d in (14, 15, 16)]
    entries = [(p, d, 0.5) for p in names[:7] for d in days] + [("P8", TODAY, 12)]
    app = start(data=sample(entries, projects=names))
    assert sorted(app.tiles()) == sorted(names[:7])


def open_panel(app, name=None):
    app.page.click("#open-menu")
    app.page.click("#open-panel")
    if name:
        app.page.locator(".row", has_text=name).click()


def test_dragging_favourites_reorders_them(start):
    app = start(data=sample([], stars=["Acme", "Garden", "Admin"]))
    app.drag(app.tile("Admin"), app.tile("Acme"), 0.2)
    assert app.tiles() == ["Admin", "Acme", "Garden"]
    app.drag(app.tile("Admin"), app.tile("Acme"), 0.8)
    app.reload()
    assert app.tiles() == ["Acme", "Admin", "Garden"]


def test_panel_moves_favourites(start):
    app = start(data=sample([], stars=["Acme", "Garden"]))
    open_panel(app, "Garden")
    app.page.click('[data-act="moveUp"]')
    assert app.tiles()[:2] == ["Garden", "Acme"]
    assert app.page.locator('[data-act="moveUp"]').is_disabled()


def test_rename_then_pick_a_colour_in_one_go(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    open_panel(app, "Acme")
    app.page.fill("#rename", "Café & co")
    app.page.click('[data-color="#ffe07a"]')  # ends the typing too
    assert app.day(TODAY) == [("Café & co", 2)]
    assert app.page.evaluate("projectById('p0').color") == "#ffe07a"
    assert app.page.input_value("#rename") == "Café & co"


@pytest.mark.parametrize("name", ["", "gárden"])
def test_a_name_must_be_new_and_not_empty(start, name):
    app = start(data=sample([("Acme", TODAY, 2)]))
    open_panel(app, "Acme")
    app.page.fill("#rename", name)
    app.page.press("#rename", "Enter")
    assert app.page.input_value("#rename") == "Acme"
    assert app.page.locator("#message").is_visible() == bool(name)
    assert app.day(TODAY) == [("Acme", 2)]


def test_close_then_reopen_by_typing_its_name(start):
    app = start(data=sample([("Acme", TODAY, 2)], stars=["Acme"]))
    open_panel(app, "Acme")
    assert app.page.locator('[data-act="deleteProject"]').count() == 0  # it has time
    app.page.click('[data-act="closeProject"]')
    app.page.click("#panel > [data-close]")
    assert "Acme" not in app.tiles()
    assert app.day(TODAY) == [("Acme", 2)]
    app.page.fill("#find", "acme")
    assert app.tiles() == ["Reopen “Acme”"]
    app.page.press("#find", "Enter")
    assert app.day(TODAY) == [("Acme", 2), ("Acme", 2)]
    assert app.page.evaluate("liveProjects().length") == 3


def test_delete_an_unused_project_then_undo(start):
    app = start(data=sample([("Acme", TODAY, 2)]))
    open_panel(app, "Garden")
    app.page.click('[data-act="deleteProject"]')
    app.page.click("#panel > [data-close]")
    assert sorted(app.tiles()) == ["Acme", "Admin"]
    app.page.click("#undo")
    assert sorted(app.tiles()) == ["Acme", "Admin", "Garden"]


def test_a_favourite_with_a_colour_already_in_the_list(start):
    app = start(data=sample([], projects=("Acme", "Garden", "Admin", "Piano")))
    app.page.click('[data-star="p3"]')
    assert "Piano and Acme have the same colour." in app.page.locator("#message").inner_text()
    app.page.click("#message button")
    colors = app.page.evaluate("tileIds().map(id => projectById(id).color)")
    assert len(set(colors)) == 4


NINE = tuple(f"P{i}" for i in range(9))
BUSY = [(p, d, 0.5) for p in NINE[:7] for d in ("2026-12-14", "2026-12-15", "2026-12-16")]


def test_a_new_project_keeps_a_place_for_a_week(start):
    app = start(data=sample(BUSY, stars=["P0"], projects=NINE))
    app.add("Kitchen")
    assert "Kitchen" in app.tiles() and "P0" in app.tiles() and len(app.tiles()) == 7
    app.page.clock.set_fixed_time(datetime(2026, 12, 29, 10, 0))
    app.reload()
    assert "Kitchen" in app.tiles()
    app.page.clock.set_fixed_time(datetime(2026, 12, 30, 10, 0))
    app.reload()
    assert sorted(app.tiles()) == sorted(NINE[:7])


def test_new_projects_take_three_places_at_most(start):
    app = start(data=sample(BUSY, projects=NINE))
    for name in ("New 1", "New 2", "New 3", "New 4"):
        app.add(name)
    assert [n for n in app.tiles() if n.startswith("New")] == ["New 2", "New 3", "New 4"]


def test_all_projects(start):
    app = start(data=sample(BUSY + [("P8", "2026-10-01", 1)], projects=NINE))
    app.page.click('[data-list="all"]')
    assert len(app.tiles()) == 9
    assert app.page.locator("#projects h3").all_inner_texts() == ["Last 30 days", "Earlier"]
    app.drag(app.tile("P8"), app.column(MON))
    assert app.day(MON) == [("P8", 2)]
    assert app.tiles()[0] == "P8"  # the last one used
    app.tile("P7").locator(".name").click()
    assert app.day(TODAY) == [("P7", 2)]
    app.page.click('[data-order="byName"]')
    assert app.tiles() == list(NINE)
    app.page.click('[data-list="mine"]')
    assert len(app.tiles()) == 7


def test_no_need_for_all_projects_when_they_fit(start):
    app = start(data=sample([]))
    assert not app.page.locator("#which-list").is_visible()


def test_themes(start):
    app = start(data=sample(BUSY, projects=NINE))
    open_panel(app, "P7")
    app.page.fill("#new-theme", "Home")
    app.page.press("#new-theme", "Enter")
    app.page.fill("#new-theme", "Music & co")
    app.page.locator(".row", has_text="P8").click()  # ends the typing too
    app.page.click('[data-theme="Home"]')
    app.page.click("#panel > [data-close]")
    app.page.click('[data-list="all"]')
    app.page.click('[data-order="themes"]')
    assert app.page.locator("#projects h3").all_inner_texts() == ["Home", "Music & co", "No theme"]
    assert app.tiles()[:3] == ["P7", "P8", "P7"]  # under each of its themes
    app.page.fill("#find", "music")
    assert app.tiles() == ["Create “music”", "P7"]
    app.reload()
    assert app.page.evaluate("projectById('p7').themes") == ["Home", "Music & co"]


@pytest.mark.parametrize("extra", [{"themes": "Home"}, {"themes": [1]}, {"created": "yesterday"}])
def test_wrong_themes_or_dates_are_refused(start, extra):
    data = sample([])
    app = start()
    assert app.page.evaluate("d => isValid(d)", data)
    data["projects"][0].update(extra)
    assert not app.page.evaluate("d => isValid(d)", data)


@pytest.mark.parametrize("locale", ["en-GB", "fr-FR"])
def test_the_list_of_all_projects_fits_its_column(start, locale):
    data = sample(BUSY, projects=NINE)
    data["projects"][0]["themes"] = ["Home"]
    app = start(data=data, locale=locale)
    app.page.click('[data-list="all"]')
    assert app.page.evaluate("[...document.querySelectorAll('.switch')].every(el => el.scrollWidth <= el.clientWidth)")


# ---- Dates

def test_moving_through_the_dates(start):
    app = start(data=sample([("Acme", "2026-12-16", 3)]))
    assert app.page.locator("#week .day").count() == 7
    app.page.click("#prev")
    assert app.page.locator(".big h2").inner_text() == "Wed 16"
    app.tile("Acme").locator(".name").click()
    assert app.day("2026-12-16") == [("Acme", 3), ("Acme", 2)]
    app.page.click("#back")
    assert app.page.locator(".big h2").inner_text() == "Today"
    assert app.page.locator("#next").is_disabled()


SHOWN = "[...document.querySelectorAll('#week .day')].map(d => d.dataset.day)"


def test_tapping_a_day_makes_it_the_big_one(start):
    app = start(data=sample([("Acme", MON, 2)]))
    before = app.page.evaluate(SHOWN)
    width = app.column(MON).bounding_box()["width"]
    app.block(MON, "Acme").locator("span").click()  # anywhere in the column
    app.settle()
    assert app.page.evaluate(SHOWN) == before
    assert app.column(MON).bounding_box()["width"] > width * 1.5
    assert app.page.locator(".big").count() == 1
    app.tile("Garden").locator(".name").click()
    assert app.day(MON) == [("Acme", 2), ("Garden", 2)]
    app.column(YESTERDAY).click(position={"x": 40, "y": 200})
    app.add("Admin")
    assert app.day(YESTERDAY) == [("Admin", 2)]
    assert "to yesterday" in app.page.locator("#hint").inner_text()
    app.page.click("#back")
    assert app.page.locator(".big h2").inner_text() == "Today"
    assert app.page.locator("#back").is_hidden()


def test_choosing_a_day_with_the_keyboard(start):
    app = start(data=sample([("Acme", MON, 2)]))
    app.column(MON).locator(".day-name").focus()
    app.page.keyboard.press("Enter")
    assert app.column(MON).locator(".day-name").get_attribute("aria-pressed") == "true"
    assert app.page.evaluate("document.activeElement.closest('.day')?.dataset.day") == MON


def test_dragging_does_not_change_the_big_day(start):
    app = start(data=sample([("Acme", MON, 2)]))
    app.drag(app.tile("Garden"), app.column(MON), 0.3)
    assert app.page.locator(".big h2").inner_text() == "Today"


def test_the_big_day_stays_when_the_screen_gets_narrower(app):
    app.page.evaluate("goTo('2026-12-17')")
    app.page.set_viewport_size({"width": 744, "height": 1000})
    app.page.wait_for_function("document.querySelectorAll('#week .day').length === 3")
    assert app.page.evaluate(SHOWN) == ["2026-12-17", "2026-12-18", "2026-12-19"]
    assert "big" in app.column("2026-12-17").get_attribute("class")


def test_a_new_day_starts_from_today_again(app):
    app.column(MON).click(position={"x": 40, "y": 200})
    app.page.clock.set_fixed_time(datetime(2026, 12, 24, 8, 0))
    app.page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    assert app.page.locator(".big h2").inner_text() == "Today"


@pytest.mark.parametrize("locale", ["en-GB", "fr-FR"])
def test_the_header_stays_on_one_line(start, locale):
    # A long header: dates over two months, half hours, and the button back to today
    app = start(data=sample([("Acme", "2026-10-02", 12.5), ("Acme", "2026-10-01", 11), ("Acme", "2026-09-30", 11)]), locale=locale)
    app.page.evaluate("goTo('2026-10-02')")
    for width in (1366, 1180, 1041, 1040, 1024, 901, 881, 880, 834, 820, 768, 744):
        app.page.set_viewport_size({"width": width, "height": 1000})
        app.page.wait_for_function("count === fit()")
        app.settle()
        assert app.page.locator("#back").is_visible()
        assert (width, app.page.locator("header").bounding_box()["height"] < 90) == (width, True)
    assert app.page.evaluate("document.querySelector('h1 img').naturalWidth") > 0
    assert app.page.get_by_role("heading", name="yesterdid", exact=True).count() == 1
    logo = app.page.locator("h1 img").bounding_box()
    assert logo["x"] < 40 and logo["y"] < 40


def test_today_follows_yesterday_and_counts(start):
    app = start(data=sample([("Acme", YESTERDAY, 2)]))
    shown = "[...document.querySelectorAll('#week .day')].map(d => d.dataset.day)"
    assert app.page.evaluate(shown)[-2:] == [YESTERDAY, TODAY]
    assert "big" in app.column(TODAY).get_attribute("class")
    app.drag(app.tile("Acme"), app.column(TODAY), 0.3)
    assert app.tile("Acme").locator("small").inner_text() == "4h"
    assert app.page.locator("#total").inner_text() == "4h"
    app.page.click("#prev")
    assert TODAY not in app.page.evaluate(shown)


def test_no_day_is_skipped_on_the_way_back(app):
    skipped = app.page.evaluate("""() => {
        const shown = () => [...document.querySelectorAll('#week .day')].map(d => d.dataset.day), skipped = [];
        for (let start = '2026-12-01'; start < yesterday(); start = addDays(start, 1)) {
            goTo(start);
            const seen = new Set(shown());
            while (!$('next').disabled) { goLater(); shown().forEach(day => seen.add(day)); }
            for (let day = start; day <= today(); day = addDays(day, 1)) if (!seen.has(day)) skipped.push([start, day]);
        }
        return skipped;
    }""")
    assert skipped == []


def test_the_date_changes_while_the_app_is_open(app):
    app.add("Acme")
    app.page.clock.set_fixed_time(datetime(2026, 12, 24, 0, 5))
    app.page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    assert app.column(TODAY).get_attribute("class") == "day"
    assert app.column("2026-12-24").get_attribute("class") == "day big"
    assert app.day(TODAY) == [("Acme", 2)]


def test_days_survive_clock_changes(start):
    app = start(now=datetime(2026, 3, 31, 0, 30))  # summer time began on Sunday 29 March
    days = app.page.evaluate("[...document.querySelectorAll('#week .day')].map(d => d.dataset.day)")
    assert days == [f"2026-03-{d}" for d in range(25, 32)]


@pytest.mark.parametrize("width, days", [(1180, 7), (820, 4), (744, 3), (390, 3)])
def test_days_shown_follow_the_width(start, width, days):
    app = start(viewport={"width": width, "height": 1000})
    app.page.wait_for_function(f"document.querySelectorAll('#week .day').length === {days}")
    assert app.page.evaluate("document.documentElement.scrollWidth") == width


# ---- Files

def test_excel_export(start, tmp_path):
    app = start(data=sample([("Garden", MON, 1), ("Acme", MON, 1.5), ("Garden", MON, 2), ("Acme", "2026-11-30", 8)]))
    app.page.click("#open-menu")
    app.page.click("#open-export")
    assert app.page.locator("#summary").inner_text() == "No time logged in this period."
    app.page.click('[data-period="thisMonth"]')
    assert app.page.locator("#summary").inner_text() == "4.5h across 2 projects"
    with app.page.expect_download() as download:
        app.page.click("#download")
    download.value.save_as(tmp_path / "out.xlsx")
    book = openpyxl.load_workbook(tmp_path / "out.xlsx")
    day = datetime(2026, 12, 21)
    assert list(book["Time"].values) == [("Date", "Project", "Hours"), (day, "Acme", 1.5), (day, "Garden", 3)]
    assert list(book["Totals"].values)[1:] == [("Garden", 3), ("Acme", 1.5), ("Total", "=SUM(B2:B3)")]


def test_back_up_then_restore(start, tmp_path):
    app = start(data=sample([("Acme", TODAY, 2)]))
    app.page.click("#open-menu")
    with app.page.expect_download() as download:
        app.page.click("#backup")
    path = tmp_path / "backup.json"
    download.value.save_as(path)
    app.block(TODAY, "Acme").locator(".del").click()
    app.page.set_input_files("#restore-file", path)
    app.page.locator("#confirm[open]").wait_for()
    assert "2h in 3 projects" in app.page.locator("#confirm-text").inner_text()
    app.page.click("#confirm-replace")
    assert app.day(TODAY) == [("Acme", 2)]
    app.page.click("#undo")
    assert app.day(TODAY) == []


@pytest.mark.parametrize("text", ["not json", "{}", json.dumps({**sample([("Acme", MON, 2)]), "projects": []}),
                                  json.dumps(sample([("Acme", MON, 2.2)])), json.dumps(sample([("Acme", "2026-02-30", 2)]))])
def test_a_wrong_file_is_refused(start, tmp_path, text):
    app = start(data=sample([("Acme", TODAY, 2)]))
    (tmp_path / "wrong.json").write_text(text)
    app.page.set_input_files("#restore-file", tmp_path / "wrong.json")
    app.page.locator("#message").wait_for()
    assert app.day(TODAY) == [("Acme", 2)]


def test_unreadable_data_is_kept_aside(start):
    app = start(data='{"broken')
    assert app.page.locator("#message").is_visible()
    app.add("Acme")
    assert app.page.evaluate("Object.keys(localStorage).filter(k => k.includes('unreadable')).map(k => localStorage[k])") == ['{"broken']


def test_reminder_to_back_up(start):
    app = start(data={**sample([("Acme", TODAY, 2)]), "settings": {"firstUse": "2026-12-01"}})
    assert app.page.locator("#banner").is_visible()
    app.page.click("#banner-hide")
    app.reload()
    assert not app.page.locator("#banner").is_visible()


def test_an_ipad_in_safari_is_told_to_install(app):
    app.page.evaluate("""() => {
        Object.defineProperty(navigator, 'standalone', { value: false });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
        showBanner();
    }""")
    assert "Add to Home Screen" in app.page.locator("#banner-text").inner_text()
    app.page.click("#banner-act")
    assert not app.page.locator("#banner").is_visible()


# ---- Languages

def test_french(start, tmp_path):
    app = start(data=sample([("Acme", TODAY, 2.5)]), locale="fr-FR")
    assert app.page.locator(".big h2").inner_text() == "Aujourd’hui"
    assert re.fullmatch(r"2,5\s?h", app.page.locator(".big .day-hours").inner_text())
    app.page.click("#open-menu")
    app.page.select_option("#language", "en")
    assert app.page.locator(".big h2").inner_text() == "Today"
    app.reload()
    assert app.page.locator(".big h2").inner_text() == "Today"


def test_other_languages_get_english(start):
    assert start(locale="de-DE").page.locator(".big h2").inner_text() == "Today"


# ---- Touch (simulated; only Chromium can)

def test_by_touch(start, engine):
    if engine != "chromium":
        pytest.skip("Playwright can only simulate touch drags in Chromium")
    app = start(data=sample([("Acme", TODAY, 4)]), has_touch=True, is_mobile=True, viewport={"width": 1180, "height": 820})
    touch = app.context.new_cdp_session(app.page)

    def swipe(source, target_x, target_y, grab=0.5):
        app.settle()
        box = source.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] * grab
        send = lambda kind, *points: touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": a, "y": b} for a, b in points]})
        send("touchStart", (x, y))
        for i in range(1, 7):
            send("touchMove", (x + (target_x(x) - x) * i / 6, y + (target_y(y) - y) * i / 6))
        send("touchEnd")
        app.settle()

    target = app.block(TODAY, "Acme").bounding_box()
    swipe(app.tile("Garden"), lambda x: target["x"] + 60, lambda y: target["y"] + target["height"] / 2)
    assert app.day(TODAY) == [("Acme", 2), ("Garden", 2), ("Acme", 2)]
    swipe(app.block(TODAY, "Garden").locator(".grip"), lambda x: x, lambda y: y - 48)
    assert app.day(TODAY)[1] == ("Garden", 3)
    app.block(TODAY, "Garden").locator(".del").tap()
    app.tile("Admin").locator(".name").tap()
    assert app.day(TODAY) == [("Acme", 2), ("Acme", 2), ("Admin", 2)]

    # In the list of all projects, up scrolls and sideways takes the project
    for i in range(20):
        app.add(f"New {i}")
        app.page.evaluate("change(() => { liveEntries().at(-1).deleted = true; })")
    app.page.locator('[data-list="all"]').tap()
    before = app.page.evaluate("liveEntries().length")
    swipe(app.page.locator("#projects .project").nth(6), lambda x: x + 4, lambda y: y - 200)
    app.page.wait_for_function("document.querySelector('#projects').scrollTop > 50")
    assert app.page.evaluate("liveEntries().length") == before
    monday = app.column(MON).bounding_box()
    swipe(app.page.locator("#projects .project").nth(9), lambda x: monday["x"] + 40, lambda y: y + 30)
    assert len(app.day(MON)) == 1


# ---- Offline

def test_works_offline(start, engine):
    if engine != "chromium":
        pytest.skip("Playwright only supports service workers in Chromium")
    app = start(service_workers="allow")
    app.add("Acme")
    app.page.evaluate("navigator.serviceWorker.ready")
    app.page.wait_for_function("navigator.serviceWorker.controller")
    app.context.set_offline(True)
    app.reload()
    assert app.day(TODAY) == [("Acme", 2)]


@pytest.fixture
def installed(browsers, tmp_path):
    """The app installed from a copy of the site, with a project logged, on an earlier week. Gives (page, publish)."""
    for name in ("index.html", "style.css", "manifest.webmanifest", "sw.js", "release.py"):
        shutil.copy(ROOT / name, tmp_path)
    for name in ("js", "lang", "icons"):
        shutil.copytree(ROOT / name, tmp_path / name)

    def publish(release=True):
        text = tmp_path / "lang" / "en.js"
        text.write_text(text.read_text().replace("today: 'Today'", "today: 'This very day'"))
        if release:
            subprocess.run([sys.executable, tmp_path / "release.py", "9.9.9"], check=True, capture_output=True)
        else:  # a new worker, but a file that isn't the one it lists
            worker = tmp_path / "sw.js"
            worker.write_text(worker.read_text().replace("const VERSION = '", "const VERSION = 'x"))
        for path in tmp_path.rglob("*.*"):  # or the server says "not modified" to a change within the same second
            os.utime(path, (time.time() + 5,) * 2)
        page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update()).catch(() => {})")

    with serving(tmp_path) as address:
        context = browsers("chromium").new_context(locale="en-GB", viewport={"width": 1280, "height": 820})
        context.set_default_timeout(9000)
        page = context.new_page()
        page.goto(address)
        page.fill("#find", "Acme")
        page.press("#find", "Enter")
        page.wait_for_function("navigator.serviceWorker.controller")
        page.click("#prev")
        yield page, publish
        context.close()


def test_updates_itself_and_carries_on(installed):
    page, publish = installed
    page.locator("#projects .name").click()
    page.locator("#projects .name").click()
    page.click("#undo")
    before = page.evaluate("[active, last, liveEntries().length]")
    page.fill("#find", "typing")
    publish()
    page.wait_for_timeout(4500)
    assert page.input_value("#find") == "typing"  # not while something is being typed
    page.press("#find", "Escape")
    page.locator("#message", has_text="Updated to version 9.9.9").wait_for()
    assert page.evaluate("[active, last, liveEntries().length]") == before
    page.click("#undo")
    assert page.evaluate("liveEntries().length") == 1
    page.click("#redo")  # undone before the update
    page.click("#redo")
    assert page.evaluate("liveEntries().length") == 3
    for _ in range(3):
        page.click("#undo")
    assert page.evaluate("liveEntries().length") == 0
    assert page.locator("#back").is_hidden() and page.locator(".big h2").inner_text() == "This very day"


def test_a_mixed_up_release_is_refused(installed):
    page, publish = installed
    publish(release=False)
    page.wait_for_timeout(1500)
    page.reload()
    assert page.locator(".big h2").inner_text() == "Today"
    assert page.evaluate("liveEntries().length") == 1


def test_the_release_is_stamped():
    assert subprocess.run([sys.executable, ROOT / "release.py", "--check"], capture_output=True).returncode == 0
