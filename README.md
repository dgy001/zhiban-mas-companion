# 🩺 Zhiban (知伴) — sJIA-MAS Early-Warning & Follow-Up Companion

> **Turning messy, scattered longitudinal lab reports into traceable early-warning signals for sJIA-MAS (Macrophage Activation Syndrome).**
>
> *把零散凌乱的历史化验单与日常症状记录，转化为可核查、可溯源的 sJIA-MAS 病情活动预警与复查参考。*

**Macrophage Activation Syndrome (MAS)** is a life-threatening complication of Systemic Juvenile Idiopathic Arthritis (sJIA) where biomarker trajectories matter far more than a single isolated lab printout. Families often accumulate hundreds of paper/photo lab reports without an easy way to chart ferritin, platelets, fibrinogen, liver enzymes, or triglycerides side by side.

**Zhiban (知伴)** combines longitudinal biomarker extraction, published clinical guideline grounding, and a clean visual trend dashboard—shown here alongside its early Streamlit + SQLite bio-hackathon prototype.

---

### 🗂️ Repository Layout

* [`standalone/`](./standalone) — Full-stack React + TypeScript + Node/Python clinical follow-up web app (`src/`, `server/`, `scripts/`, `tests/`, and public clinical guideline PDFs under `knowledge/`).
* [`streamlit-prototype/`](./streamlit-prototype) — Early Bio-Hackathon MVP built with Streamlit, Plotly, rule engines (`rules/`), and SQLite schema (`db/database.py`).

---

### 🔒 Sanitization & Privacy Notice

This public repository contains **source code and published clinical literature references only**:
* All patient records, lab images, SQLite databases, `.env` secrets, and private deployment IP/credentials have been completely excluded.
* Please configure your own `.env` from `.env.example` before running locally.

---

### ⚠️ Medical Disclaimer

**This software is a research and clinical-decision-support prototype built for educational and hackathon exploration. It is NOT a medical device and does NOT replace licensed physician diagnosis or emergency medical care.**
