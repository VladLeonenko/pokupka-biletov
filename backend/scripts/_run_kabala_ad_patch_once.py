#!/usr/bin/env python3
"""One-shot: patch stale Kabala ads. Reads /tmp/yd-direct.env then deletes it."""
from __future__ import annotations

import json
import os
import urllib.request
from pathlib import Path

ENV = Path("/tmp/yd-direct.env")
CID = 709742229


def load_env(path: Path) -> None:
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ[k.strip()] = v.strip().strip('"').strip("'")


def call(service: str, method: str, params: dict) -> dict:
    token = os.environ["YANDEX_DIRECT_TOKEN"]
    login = os.environ.get("YANDEX_DIRECT_LOGIN", "")
    url = f"https://api.direct.yandex.com/json/v5/{service}"
    body = json.dumps({"method": method, "params": params}, ensure_ascii=False).encode()
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept-Language": "ru",
        "Content-Type": "application/json; charset=utf-8",
    }
    if login:
        headers["Client-Login"] = login
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode())
    if "error" in data:
        raise RuntimeError(json.dumps(data["error"], ensure_ascii=False))
    return data.get("result") or {}


def main() -> int:
    load_env(ENV)
    ads = (
        call(
            "ads",
            "get",
            {
                "SelectionCriteria": {"CampaignIds": [CID]},
                "FieldNames": ["Id", "State", "Status"],
                "TextAdFieldNames": ["Title", "Title2", "Text"],
            },
        ).get("Ads")
        or []
    )
    updates = []
    for a in ads:
        t = a.get("TextAd") or {}
        title = t.get("Title") or ""
        title2 = t.get("Title2") or ""
        text = t.get("Text") or ""
        blob = f"{title} {title2} {text}".lower()
        if not (
            "лучш" in blob
            or "12 325" in f"{title} {title2} {text}"
            or "эксклюз" in blob
            or "сильные ряды" in blob
        ):
            continue
        if "лучшие места" in blob:
            nt, n2, nx = (
                "Кабала святош — билеты онлайн",
                "МХТ, декабрь–январь",
                "Свободные места на схеме. Оплата сразу, билет на почту",
            )
        elif "эксклюз" in blob:
            nt, n2, nx = (
                "Билеты МХТ на Кабала святош",
                "Выбор мест на схеме",
                "Оформите онлайн — электронный билет сразу после оплаты",
            )
        else:
            nt, n2, nx = (
                "Билеты на Кабала святош",
                "Схема зала онлайн",
                "Даты декабрь–январь. Купить билет с выбором места",
            )
        print(f"PATCH {a['Id']} => {nt} / {n2}")
        updates.append(
            {
                "Id": a["Id"],
                "TextAd": {"Title": nt[:56], "Title2": n2[:30], "Text": nx[:81]},
            }
        )
    print("count", len(updates))
    if updates:
        print(call("ads", "update", {"Ads": updates}).get("UpdateResults"))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    finally:
        try:
            ENV.unlink(missing_ok=True)
        except Exception:
            pass
