def change_rate(prev, curr):
    """计算变化率。prev 为 0 或 None 时返回 0。"""
    if prev is None or curr is None or prev == 0:
        return 0.0
    return (curr - prev) / abs(prev)


def analyze_trends(records):
    """
    records: list of dict，按时间升序。
    返回最近一次相对上一次的变化趋势。
    """
    result = {}
    if len(records) < 2:
        return result

    prev, curr = records[-2], records[-1]

    # 这些指标"升高"是恶化
    higher_worse = {
        "ferritin": "铁蛋白",
        "ast": "AST",
        "tg": "甘油三酯",
        "ldh": "LDH",
    }
    # 这些指标"降低"是恶化
    lower_worse = {
        "plt": "血小板",
        "fbg": "纤维蛋白原",
    }

    for key, name in higher_worse.items():
        r = change_rate(prev.get(key), curr.get(key))
        result[key] = {
            "name": name,
            "rate": round(r, 4),
            "direction": "上升" if r > 0 else ("下降" if r < 0 else "持平"),
            "worse": r > 0.2,
        }

    for key, name in lower_worse.items():
        r = change_rate(prev.get(key), curr.get(key))
        result[key] = {
            "name": name,
            "rate": round(r, 4),
            "direction": "上升" if r > 0 else ("下降" if r < 0 else "持平"),
            "worse": r < -0.2,
        }

    # 新增临床症状
    for flag, name in [("spleen", "新发脾大"), ("cns", "新发中枢神经系统受累"), ("bleeding", "新发出血现象")]:
        if not prev.get(flag) and curr.get(flag):
            result[flag] = {
                "name": name,
                "rate": 0,
                "direction": "新发",
                "worse": True,
            }

    return result
