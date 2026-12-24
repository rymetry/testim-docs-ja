"""EN と JA で一致しなければならない literal を本文から取り出す純粋関数。"""

from __future__ import annotations

import html
import re
from collections import Counter

__all__ = ["number_counts"]

_LIST_NUMBER = re.compile(r"^\d+\.\s")
# URL は invariant token として全体を別に比較する。JA は URL の直後に空白なしで文が続く。
_NOT_A_NUMBER = re.compile(r"https?://[!-~]+|3rd party")
_MILLIONS = re.compile(r"(\d+) million")
_NUMBER = re.compile(r"\d+(?:\.\d+)*")


def number_counts(text: str) -> Counter[str]:
    """segment の ``textNorm`` に現れる数値と回数。行頭の ``N.`` はリスト番号なので含めない。"""
    text = _LIST_NUMBER.sub("", html.unescape(text))
    text = _NOT_A_NUMBER.sub("", text)
    # 英語の million は日本語では万で書く (16 million = 1600 万)。
    text = _MILLIONS.sub(lambda m: str(int(m[1]) * 100), text)
    return Counter(_NUMBER.findall(text))
