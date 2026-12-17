from rules.static import Measurement, mas_2016, ms_score, hLH_2004
from rules.dynamic import analyze_trends
from db.database import get_measurements, add_alert


def run_agent(patient_id):
    """
    输入：病人 ID
    输出：预警结果字典
    """
    records = get_measurements(patient_id)
    if not records:
        return {"level": "无数据", "reason": ["尚无记录"], "advice": "请先录入指标", "details": {}}

    latest = records[-1]

    m = Measurement(
        ferritin=latest.get("ferritin") or 0,
        plt=latest.get("plt") or 0,
        ast=latest.get("ast") or 0,
        tg=latest.get("tg") or 0,
        fbg=latest.get("fbg") or 0,
        ldh=latest.get("ldh") or 0,
        cns=latest.get("cns") or 0,
        bleeding=latest.get("bleeding") or 0,
        arthritis=latest.get("arthritis") or 0,
        fever=latest.get("fever") or 0,
        spleen=latest.get("spleen") or 0,
        fever_days=latest.get("fever_days") or 0,
    )

    static_2016 = mas_2016(m)
    ms = ms_score(m)
    hlh = hLH_2004(m)
    trends = analyze_trends(records)

    level = "绿色"
    reasons = []

    # 红色：任意高危命中
    if static_2016["met"]:
        level = "红色"
        reasons.append("满足 2016 MAS 标准：" + "、".join(static_2016["reasons"]))
    if ms["high_risk"]:
        level = "红色"
        reasons.append(f"MS 评分 {ms['score']} ≥ -2.1")
    if hlh["met"]:
        level = "红色"
        reasons.append(f"HLH 2004 满足 {hlh['items']}/5 条以上")

    # 橙色：动态趋势恶化
    if level != "红色":
        for key, v in trends.items():
            if v["worse"]:
                level = "橙色"
                reasons.append(f"{v['name']} {v['direction']} {abs(v['rate']) * 100:.1f}%")

    # 黄色：单项明显异常但未达红/橙
    if level == "绿色":
        yellow_flags = []
        if m.ferritin > 500:
            yellow_flags.append(f"铁蛋白 {m.ferritin}")
        if m.plt < 150:
            yellow_flags.append(f"血小板 {m.plt}")
        if m.ast > 48:
            yellow_flags.append(f"AST {m.ast}")
        if yellow_flags:
            level = "黄色"
            reasons.append("单项异常：" + "、".join(yellow_flags))

    if not reasons:
        reasons.append("各项指标未见明显异常")

    advice_map = {
        "红色": "建议立即联系风湿免疫科或急诊，不应等待全部指标达标。",
        "橙色": "建议 24–48 小时内就医复查血常规、铁蛋白、AST、TG、Fbg、凝血。",
        "黄色": "建议 1 周内复诊，每日或隔日记录体温和关键指标。",
        "绿色": "继续按计划随访，保持记录。",
    }
    advice = advice_map.get(level, "继续监测")

    # 写入预警日志
    try:
        add_alert(patient_id, latest.get("id"), level, "；".join(reasons))
    except Exception as e:
        print("写预警日志失败：", e)

    return {
        "level": level,
        "reason": reasons,
        "advice": advice,
        "details": {
            "2016标准": static_2016,
            "MS评分": ms,
            "HLH2004": hlh,
            "动态趋势": trends,
        },
        "latest": latest,
    }


if __name__ == "__main__":
    import sys
    pid = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    result = run_agent(pid)
    print("=" * 40)
    print("预警等级：", result["level"])
    print("原因：")
    for r in result["reason"]:
        print("  -", r)
    print("建议：", result["advice"])
    print("=" * 40)

