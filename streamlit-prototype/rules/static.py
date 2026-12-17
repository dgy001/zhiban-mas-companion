from dataclasses import dataclass

@dataclass
class Measurement:
    ferritin: float
    plt: float
    ast: float
    tg: float
    fbg: float
    ldh: float = 0
    cns: int = 0
    bleeding: int = 0
    arthritis: int = 0
    fever: int = 0
    spleen: int = 0
    fever_days: int = 0

def mas_2016(m: Measurement):
    if m.ferritin <= 684:
        return {"met": False, "reason": "铁蛋白未>684 ng/mL"}
    count = 0
    reasons = []
    if m.plt < 181:
        count += 1; reasons.append("PLT<181×10⁹/L")
    if m.ast > 48:
        count += 1; reasons.append("AST>48 U/L")
    if m.tg > 156:
        count += 1; reasons.append("TG>156 mg/dL")
    if m.fbg < 3.6:
        count += 1; reasons.append("Fbg<3.6 g/L")
    return {"met": count >= 2, "count": count, "reasons": reasons}

def ms_score(m: Measurement):
    score = (
        2.44 * m.cns
        + 1.54 * m.bleeding
        - 1.30 * m.arthritis
        - 0.003 * m.plt
        + 0.001 * m.ldh
        - 0.004 * m.fbg
        + 0.0001 * m.ferritin
    )
    return {"score": round(score, 3), "high_risk": score >= -2.1}

def hLH_2004(m: Measurement):
    items = 0
    reasons = []
    if m.fever and m.fever_days > 7:
        items += 1; reasons.append("发热>38.5℃持续>1周")
    if m.spleen:
        items += 1; reasons.append("脾大")
    if m.plt < 100:
        items += 1; reasons.append("血小板减少")
    if m.tg > 3.0 or m.fbg < 1.5:
        items += 1; reasons.append("TG>3 mmol/L 或 Fbg<1.5 g/L")
    if m.ferritin > 500:
        items += 1; reasons.append("铁蛋白>500 μg/L")
    return {"items": items, "met": items >= 5, "reasons": reasons}


