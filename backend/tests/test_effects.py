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
