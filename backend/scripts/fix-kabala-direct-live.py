#!/usr/bin/env python3
"""Kabala Direct: убрать минус «хабенский», переписать объявления без «лучших мест» / 12325.

Не трогает DailyBudget. Секреты в лог не пишет.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENV_PATH = ROOT / "backend" / ".env"
KABALA_CID = 709742229
DROP_NEG = {"хабенский", "хабенского", "хабенскому"}

# title → (title2, text) — матч по Title существующего TextAd
AD_PATCHES = {
    "Купить билеты Кабала святош": (
        "Декабрь и январь",
        "Места в наличии. Схема зала, оплата онлайн, e-билет",
    ),
    "Кабала святош — купить билет": (
        "МХТ, выбор мест",
        "Все доступные даты. Выберите место на схеме и оплатите",
    ),
    "Билеты на Кабала святош": (
        "Схема зала онлайн",
        "Даты декабрь–январь. Купить билет с выбором места",
    ),
    "Кабала святош — билеты МХТ": (
        "Оплата онлайн",
        "Билеты в наличии на ближайшие даты. Схема и e-билет",
    ),
    "Билеты МХТ на Кабала святош": (
        "Выбор мест на схеме",
        "Оформите онлайн — электронный билет сразу после оплаты",
    ),
    "Кабала святош — лучшие места": (
        "МХТ, декабрь–январь",
        "Свободные места на схеме. Оплата сразу, билет на почту",
    ),
    "Кабала святош — билеты онлайн": (
        "МХТ, декабрь–январь",
        "Свободные места на схеме. Оплата сразу, билет на почту",
    ),
    "Билеты Кабала святош — все даты": (
        "Купить с выбором места",
        "Оплата онлайн. После оплаты билет на почту",
    ),
}


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


load_env(ENV_PATH)
# prod token fallback via env already set in shell
TOKEN = os.environ.get("YANDEX_DIRECT_TOKEN", "").strip()
LOGIN = os.environ.get("YANDEX_DIRECT_LOGIN", "").strip()


def call(service: str, method: str, params: dict) -> dict:
    url = f"https://api.direct.yandex.com/json/v5/{service}"
    body = json.dumps({"method": method, "params": params}, ensure_ascii=False).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {TOKEN}",
        "Accept-Language": "ru",
        "Content-Type": "application/json; charset=utf-8",
    }
    if LOGIN:
        headers["Client-Login"] = LOGIN
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code}: {raw[:1500]}") from e
    if "error" in data:
        raise RuntimeError(json.dumps(data["error"], ensure_ascii=False))
    return data.get("result") or {}


def strip_negs(items: list[str]) -> tuple[list[str], list[str]]:
    kept, dropped = [], []
    for x in items or []:
        s = str(x or "").strip()
        if not s:
            continue
        if s.lower() in DROP_NEG:
            dropped.append(s)
            continue
        kept.append(s)
    # uniq keep order
    out, seen = [], set()
    for x in kept:
        k = x.lower()
        if k in seen:
            continue
        seen.add(k)
        out.append(x)
    return out, dropped


def fix_campaign_negatives(cid: int) -> None:
    res = call(
        "campaigns",
        "get",
        {
            "SelectionCriteria": {"Ids": [cid]},
            "FieldNames": ["Id", "Name", "NegativeKeywords"],
        },
    )
    camp = (res.get("Campaigns") or [None])[0]
    if not camp:
        raise RuntimeError(f"campaign {cid} not found")
    existing = list((camp.get("NegativeKeywords") or {}).get("Items") or [])
    kept, dropped = strip_negs(existing)
    print(f"campaign negatives: {len(existing)} → {len(kept)}, drop={dropped}")
    if not dropped:
        return
    call(
        "campaigns",
        "update",
        {"Campaigns": [{"Id": cid, "NegativeKeywords": {"Items": kept}}]},
    )
    print("  campaign negatives updated")


def fix_adgroup_negatives(cid: int) -> None:
    res = call(
        "adgroups",
        "get",
        {
            "SelectionCriteria": {"CampaignIds": [cid]},
            "FieldNames": ["Id", "Name", "NegativeKeywords", "Status"],
        },
    )
    updates = []
    for g in res.get("AdGroups") or []:
        existing = list((g.get("NegativeKeywords") or {}).get("Items") or [])
        kept, dropped = strip_negs(existing)
        if not dropped:
            continue
        print(f"  adgroup {g['Id']} {g.get('Name')}: drop={dropped}")
        updates.append({"Id": g["Id"], "NegativeKeywords": {"Items": kept}})
    if updates:
        call("adgroups", "update", {"AdGroups": updates})
        print(f"  adgroups updated: {len(updates)}")
    else:
        print("  adgroup negatives: nothing to drop")


def rename_title_if_needed(title: str) -> str | None:
    """Старый title «лучшие места» → новый, иначе None (title не меняем)."""
    if title == "Кабала святош — лучшие места":
        return "Кабала святош — билеты онлайн"
    return None


def fix_ads(cid: int) -> None:
    res = call(
        "ads",
        "get",
        {
            "SelectionCriteria": {"CampaignIds": [cid]},
            "FieldNames": ["Id", "AdGroupId", "State", "Status", "Type"],
            "TextAdFieldNames": ["Title", "Title2", "Text", "Href"],
        },
    )
    updates = []
    for a in res.get("Ads") or []:
        t = a.get("TextAd") or {}
        title = t.get("Title") or ""
        patch = AD_PATCHES.get(title)
        new_title = rename_title_if_needed(title)
        if not patch and not new_title:
            # stale price / «лучш» anywhere
            title2 = t.get("Title2") or ""
            text = t.get("Text") or ""
            if "12 325" in title2 or "12 325" in text or "лучш" in (title + title2 + text).lower():
                print(f"  WARN unpatched stale ad id={a['Id']} T1={title!r} T2={title2!r}")
            continue
        title2, text = patch if patch else (t.get("Title2") or "", t.get("Text") or "")
        if new_title:
            title = new_title
            if not patch:
                title2, text = AD_PATCHES.get(title, (title2, text))
        body = {
            "Id": a["Id"],
            "TextAd": {
                "Title": title[:56],
                "Title2": title2[:30],
                "Text": text[:81],
            },
        }
        updates.append(body)
        print(f"  patch ad {a['Id']}: {title!r} / {title2!r}")
    if updates:
        # Direct allows update TextAd fields
        out = call("ads", "update", {"Ads": updates})
        for i, item in enumerate(out.get("UpdateResults") or []):
            if "Errors" in item:
                print(f"  FAIL update[{i}]: {json.dumps(item, ensure_ascii=False)}")
            else:
                print(f"  OK update[{i}] id={item.get('Id')}")
    else:
        print("  ads: nothing matched for patch")


def main() -> int:
    if not TOKEN:
        print("No YANDEX_DIRECT_TOKEN", file=sys.stderr)
        return 1
    print(f"=== Kabala live fix campaign={KABALA_CID} ===")
    fix_campaign_negatives(KABALA_CID)
    fix_adgroup_negatives(KABALA_CID)
    fix_ads(KABALA_CID)
    print("done")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
