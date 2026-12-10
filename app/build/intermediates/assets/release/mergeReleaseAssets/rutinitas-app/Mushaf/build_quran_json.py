#!/usr/bin/env python3
import json
import re
import sqlite3
from pathlib import Path

LAYOUT_DB = Path("qpc-v2-15-lines.db")
WORDS_DB = Path("qpc-hafs-word-by-word.db")
OUT_JSON = Path("quran-mushaf.json")
WOFF2_PATH = Path("UthmanicHafs.woff2")

ARABIC_MARKER_RE = re.compile(r"^[\u06dd\u0660-\u0669]+$")


def parse_opt_int(val):
  if val is None:
      return None
  if isinstance(val, bool):
      return int(val)
  if isinstance(val, int):
      return val
  s = str(val).strip()
  if not s:
      return None
  return int(s)


def parse_bool_flag(val):
  if val is None:
      return 0
  if isinstance(val, bool):
      return 1 if val else 0
  if isinstance(val, int):
      return 1 if val != 0 else 0
  s = str(val).strip().lower()
  if not s or s in ("0", "false", "no"):
      return 0
  if s in ("1", "true", "yes"):
      return 1
  return 1 if int(s) != 0 else 0


def main() -> None:
  if not LAYOUT_DB.exists() or not WORDS_DB.exists():
      raise FileNotFoundError("Both qpc-v2-15-lines.db and qpc-hafs-word-by-word.db must exist.")

  w_conn = sqlite3.connect(str(WORDS_DB))
  l_conn = sqlite3.connect(str(LAYOUT_DB))

  words_by_id = {}
  ayah_max_word = {}
  s1a1_words = []
  for row_id, _location, surah, ayah, word_num, text in w_conn.execute(
      "SELECT id, location, surah, ayah, word, text FROM words"
  ):
      rid = parse_opt_int(row_id)
      s = parse_opt_int(surah)
      a = parse_opt_int(ayah)
      wnum = parse_opt_int(word_num)
      if rid is None or s is None or a is None or wnum is None:
          raise ValueError(f"Invalid word row: id={row_id!r}, surah={surah!r}, ayah={ayah!r}, word={word_num!r}")
      clean_txt = str(text or "").strip()
      words_by_id[rid] = (s, a, wnum, clean_txt)
      key = (s, a)
      if wnum > ayah_max_word.get(key, 0):
          ayah_max_word[key] = wnum
      if s == 1 and a == 1:
          s1a1_words.append((wnum, clean_txt))

  print(f"Loaded {len(words_by_id)} words from {WORDS_DB.name}")

  s1a1_words.sort(key=lambda item: item[0])
  basmala_tokens = [txt for _wnum, txt in s1a1_words if not ARABIC_MARKER_RE.match(txt)]
  basmala_text = " ".join(basmala_tokens) if basmala_tokens else "بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ"

  pages_map = {p: [] for p in range(1, 605)}
  non_15_pages = {}
  unexpected_markers = []
  seen_word_ids = set()

  cur = l_conn.execute(
      "SELECT page_number, line_number, line_type, is_centered, first_word_id, last_word_id, surah_number "
      "FROM pages ORDER BY page_number ASC, line_number ASC"
  )
  for page_num, line_num, line_type, is_centered, first_wid, last_wid, surah_num in cur:
      pg = parse_opt_int(page_num)
      ln = parse_opt_int(line_num)
      if pg is None or not (1 <= pg <= 604) or ln is None or ln < 1:
          raise ValueError(f"Invalid page/line index: page={page_num!r}, line={line_num!r}")
      ltype = str(line_type or "").strip()
      centered = parse_bool_flag(is_centered)
      s_num = parse_opt_int(surah_num)
      f_wid = parse_opt_int(first_wid)
      l_wid = parse_opt_int(last_wid)

      if ltype == "surah_name":
          if s_num is not None and not (1 <= s_num <= 114):
              raise ValueError(f"Invalid surah_number on page {pg} line {ln}: {surah_num!r}")
          entry = {"n": ln, "t": "surah_name", "c": centered}
          if s_num is not None:
              entry["s"] = s_num
          pages_map[pg].append(entry)
      elif ltype == "basmallah":
          entry = {"n": ln, "t": "basmallah", "c": 1}
          if s_num is not None and s_num > 0:
              entry["s"] = s_num
          pages_map[pg].append(entry)
      elif ltype == "ayah":
          if f_wid is None or l_wid is None or f_wid > l_wid:
              raise ValueError(f"Invalid word range on page {pg} line {ln}: {first_wid!r}..{last_wid!r}")
          line_words = []
          for wid in range(f_wid, l_wid + 1):
              if wid not in words_by_id:
                  raise KeyError(f"Missing word id {wid} referenced on page {pg} line {ln}")
              seen_word_ids.add(wid)
              s, a, wnum, txt = words_by_id[wid]
              if wnum == ayah_max_word[(s, a)] and not ARABIC_MARKER_RE.match(txt):
                  if len(unexpected_markers) < 10:
                      unexpected_markers.append((s, a, wnum, txt))
              line_words.append([s, a, txt])
          pages_map[pg].append({"n": ln, "t": "ayah", "c": centered, "w": line_words})
      else:
          raise ValueError(f"Unknown line_type '{ltype}' on page {pg} line {ln}")

  pages_out = []
  for pg in range(1, 605):
      lines = pages_map[pg]
      if not lines:
          raise ValueError(f"Page {pg} has 0 lines.")
      if len(lines) != 15:
          non_15_pages[pg] = len(lines)
      pages_out.append(lines)

  for pg_idx in range(604):
      lines = pages_out[pg_idx]
      for idx, line in enumerate(lines):
          if line["t"] == "surah_name" and line.get("s") is None:
              inferred = None
              for j in range(idx + 1, len(lines)):
                  if lines[j]["t"] == "ayah" and lines[j]["w"]:
                      inferred = lines[j]["w"][0][0]
                      break
              if inferred is None:
                  for nxt_pg in range(pg_idx + 1, 604):
                      for nxt_line in pages_out[nxt_pg]:
                          if nxt_line["t"] == "ayah" and nxt_line["w"]:
                              inferred = nxt_line["w"][0][0]
                              break
                      if inferred is not None:
                          break
              if inferred is None:
                  raise ValueError(f"Could not determine surah_number on page {pg_idx + 1} line {line['n']}")
              line["s"] = inferred
      for idx, line in enumerate(lines):
          if line["t"] == "basmallah" and "s" not in line:
              if idx > 0 and lines[idx - 1]["t"] == "surah_name":
                  line["s"] = lines[idx - 1]["s"]
              else:
                  for j in range(idx + 1, len(lines)):
                      if lines[j]["t"] == "ayah" and lines[j]["w"]:
                          line["s"] = lines[j]["w"][0][0]
                          break

  page_end_ayahs = []
  for pg in range(1, 605):
      ayahs_in_pg = []
      for l in pages_out[pg - 1]:
          if l["t"] == "ayah":
              for w in l["w"]:
                  ref = (w[0], w[1])
                  if not ayahs_in_pg or ayahs_in_pg[-1] != ref:
                      ayahs_in_pg.append(ref)
      if ayahs_in_pg:
          page_end_ayahs.append((pg, ayahs_in_pg[0], ayahs_in_pg[-1]))
  cross_page = [
      (page_end_ayahs[i][0], page_end_ayahs[i][2])
      for i in range(len(page_end_ayahs) - 1)
      if page_end_ayahs[i][2] == page_end_ayahs[i + 1][1]
  ]

  info_row = l_conn.execute("SELECT name FROM info LIMIT 1").fetchone()
  payload = {
      "meta": {
          "name": str(info_row[0]) if info_row else "QCF V2 (1421H print)",
          "script": "KFGQPC Hafs",
          "basmala": basmala_text,
          "pagesCount": 604,
          "linesPerPage": 15,
      },
      "pages": pages_out,
  }

  OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
  w_conn.close()
  l_conn.close()

  size_kb = OUT_JSON.stat().st_size / 1024
  print(f"Wrote {OUT_JSON} ({size_kb:.1f} KB)")
  print(f"Words mapped: {len(seen_word_ids)} / {len(words_by_id)}")
  print(f"Pages with != 15 lines: {non_15_pages}")
  print(f"Cross-page split ayahs: {cross_page}")
  print(f"Non-digit final ayah tokens (first 10): {unexpected_markers}")

  if WOFF2_PATH.exists():
      try:
          from fontTools.ttLib import TTFont

          tt = TTFont(str(WOFF2_PATH))
          names = [n.toUnicode() for n in tt["name"].names if n.nameID in (1, 4, 6)]
          cmap = tt.getBestCmap() or {}
          print(f"Font names: {sorted(set(names))}")
          print(f"Has U+06DD (End of Ayah): {0x06DD in cmap}, Has U+0661 (Arabic 1): {0x0661 in cmap}")
      except Exception as exc:
          print(f"Font inspection skipped ({exc})")


if __name__ == "__main__":
  main()