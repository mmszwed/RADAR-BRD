"""Method validation without a database: inject a known effect into random counts and check it is recovered."""

import math
import random

import pytest

from app.effects import ACTIONS, estimate, pool, prior_of, window
from app.streets import street_type


def poisson(rng, lam):
    # Knuth for small means, normal approximation for large ones
    if lam > 50:
        return max(0, round(rng.gauss(lam, math.sqrt(lam))))
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


@pytest.mark.parametrize("true_theta", [0.6, 1.0, 1.3])
def test_recovers_injected_effect_despite_city_growth(true_theta):
    rng = random.Random(7)
    covered, thetas = 0, []
    for _ in range(400):
        site_rate, growth = rng.uniform(20, 60), 2.5  # the app grows 2.5x between windows
        comp_before = poisson(rng, 8000)
        comp_after = poisson(rng, 8000 * growth)
        before = poisson(rng, site_rate)
        after = poisson(rng, site_rate * growth * true_theta)
        r = estimate(before, after, comp_before, comp_after)
        thetas.append(r["theta"])
        covered += r["low"] <= true_theta <= r["high"]
    mean = sum(thetas) / len(thetas)
    assert abs(mean - true_theta) < 0.08
    assert covered / 400 > 0.9  # the 95% interval holds the truth most of the time


def test_naive_before_after_would_be_wrong():
    # 20 before, 40 after looks like a disaster, but the whole city tripled: the change actually helped
    r = estimate(20, 40, 10000, 30000)
    assert r["theta"] < 0.7


def test_window_needs_data_on_both_sides():
    start = 2020 * 12 + 5
    end_data = 2026 * 12 + 10
    assert window(start + 3, start + 4, start, end_data)[0] is None  # too early
    assert window(end_data - 6, end_data - 5, start, end_data)[0] is None  # too recent
    assert window(start + 30, start + 33, start, end_data)[0] == 24
    assert window(start + 15, start + 16, start, end_data)[0] == 15  # symmetric, shorter side wins


def test_library_moves_from_foreign_to_local():
    prior = prior_of(ACTIONS["CYCLEWAY_NEW"])
    weak = pool([(math.log(1.0), 0.8)], prior)
    strong = pool([(math.log(1.0), 0.05)], prior)
    assert weak["local_weight"] < 0.3 < 0.9 < strong["local_weight"]
    assert abs(strong["cmf"] - 1.0) < 0.05


def test_street_types():
    assert street_type({"highway": "primary", "lanes": "2"}) == "arteria"
    assert street_type({"highway": "tertiary", "maxspeed": "50"}) == "zbiorcza"
    assert street_type({"highway": "residential"}) == "osiedlowa"
    assert street_type({"highway": "tertiary", "maxspeed": "30"}) == "osiedlowa"


# ---------- catalog: problem -> solutions, conditions, urgency ----------

from app.city_map import LAYERS  # noqa: E402
from app.city_reports import PROBLEMS  # noqa: E402
from app.effects import EVIDENCE, HORIZONS, _matches, is_candidate, order, urgency  # noqa: E402
from app.streets import profile, same_street, street_of  # noqa: E402


def test_catalog_is_consistent():
    for code, a in ACTIONS.items():
        assert a["horizon"] in HORIZONS and a["evidence"] in EVIDENCE, code
        assert a["cost"] in ("mały", "średni", "duży") and a["streets"], code
        assert all(p in PROBLEMS for p in a["problems"]), code
        for key in ("check", "require"):
            if key in a:
                assert a[key]["layer"] in LAYERS and a[key]["radius_m"] > 0, code
        assert (a["prior"] is None) == (a["evidence"] == "E") or a["evidence"] == "C", code


def test_every_problem_has_a_fast_solution():
    for problem in PROBLEMS:
        if problem == "INNE":
            continue
        fast = [
            c
            for c, a in ACTIONS.items()
            # an injury place (SOR) gets solutions from its injuries, a report cluster from its problem
            if is_candidate(a, problem, 1 if problem == "SOR" else 0)
            and a["horizon"] in ("immediate", "organizational")
        ]
        assert fast, problem


def test_cars_on_pavement_never_get_speed_humps():
    # injuries nearby must not open solutions for another problem
    assert not is_candidate(ACTIONS["SPEED_HUMPS"], "ZASTAWIONY_CHODNIK", sor_hits=7)
    assert is_candidate(ACTIONS["BOLLARDS"], "ZASTAWIONY_CHODNIK", sor_hits=0)
    assert is_candidate(ACTIONS["SPEED_HUMPS"], "SOR", sor_hits=2)  # a SOR case still gets them
    assert not is_candidate(ACTIONS["SPEED_HUMPS"], "SOR", sor_hits=0)


def test_sor_patterns_use_circumstances():
    tram_fall = {"vehicle": "bicycle", "mechanism": "fall", "circumstances": ("tram_tracks",)}
    hole_fall = {"vehicle": "bicycle", "mechanism": "fall", "circumstances": ("surface_defect",)}
    assert _matches(ACTIONS["TRAM_CROSSING_REBUILD"]["sor"], tram_fall)
    assert not _matches(ACTIONS["TRAM_CROSSING_REBUILD"]["sor"], hole_fall)
    assert _matches(ACTIONS["SURFACE_RENEWAL"]["sor"], hole_fall)


def test_order_puts_fast_first_and_marks_one_most_urgent():
    items = order(
        [
            {"horizon": "infrastructure", "cost": "duży", "expected_reduction": 5.0},
            {"horizon": "immediate", "cost": "mały", "expected_reduction": None},
            {"horizon": "infrastructure", "cost": "mały", "expected_reduction": 2.0},
            {"horizon": "infrastructure", "cost": "mały", "expected_reduction": None},
        ]
    )
    assert items[0]["horizon"] == "immediate" and items[0]["most_urgent"]
    assert [i["expected_reduction"] for i in items[1:]] == [2.0, 5.0, None]  # 2/1 > 5/10, expert last
    assert sum(i["most_urgent"] for i in items) == 1


def test_urgency_grows_with_severity_and_vulnerable_users():
    calm = urgency([], 3, 3, "osiedlowa", 30, "ZNAK")
    child = {
        "vehicle": "bicycle",
        "mechanism": "collision_motor_vehicle",
        "age_band": "0-17",
        "hospitalization": "yes",
        "surgery": "yes",
        "circumstances": (),
    }
    hot = urgency([child] * 5, 60, 20, "arteria", 50, "ZASTAWIONY_CHODNIK")
    assert 0 <= calm["score"] < hot["score"] <= 100
    assert hot["level"] in ("wysoka", "średnia") and calm["level"] == "niska"
    assert sum(p["max"] for p in hot["parts"]) == 100


def test_street_from_address_wins_over_nearest_segment():
    assert street_of("ul. Głogowska 12/3") == "glogowska" and street_of("67") is None
    assert same_street("Święty Marcin", "swiety marcin")
    near = profile(52.4077, 16.9234)
    named = profile(52.4077, 16.9234, name="Święty Marcin 33")
    assert near["street"] != "Święty Marcin" and near["matched_by"] == "najbliższy odcinek"
    assert named["street"] == "Święty Marcin" and named["matched_by"] == "ulica z adresu"
