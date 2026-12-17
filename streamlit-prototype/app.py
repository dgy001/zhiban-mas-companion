import streamlit as st
import pandas as pd
import plotly.express as px
from db.database import (
    init_db, add_patient, add_measurement,
    get_measurements, get_alerts, get_patients
)
from agent import run_agent

init_db()

st.set_page_config(page_title="sJIA-MAS 预警平台", layout="wide")
st.title("sJIA 合并 MAS 动态预警平台")
st.caption("本工具仅辅助预警，不替代医生诊断与治疗。")

# ---------- 侧边栏：病人管理 ----------
st.sidebar.header("病人管理")

patients = get_patients()
patient_options = {f"{p['id']} - {p['name']} ({p['age']}岁 {p['sex']})": p['id'] for p in patients}

if not patient_options:
    st.sidebar.warning("暂无病人，请先新建")
    with st.sidebar.form("new_patient"):
        name = st.text_input("姓名")
        age = st.number_input("年龄", min_value=0, max_value=18, value=5)
        sex = st.selectbox("性别", ["男", "女"])
        diagnosis = st.text_input("诊断", value="sJIA")
        submitted = st.form_submit_button("新建病人")
        if submitted and name:
            pid = add_patient(name, age, sex, diagnosis)
            st.success(f"已创建病人 ID: {pid}")
            st.rerun()
    st.stop()

selected_label = st.sidebar.selectbox("选择病人", list(patient_options.keys()))
patient_id = patient_options[selected_label]

st.sidebar.subheader("历史预警")
alerts = get_alerts(patient_id)
if alerts:
    for a in alerts[:5]:
        st.sidebar.write(f"{a['created_at'][:16]} | {a['level']} | {a['reason']}")
else:
    st.sidebar.write("暂无预警记录")

# ---------- 主界面 ----------
tab1, tab2, tab3 = st.tabs(["预警分析", "指标趋势", "录入新记录"])

with tab1:
    st.subheader("当前预警")
    if st.button("运行分析", type="primary"):
        result = run_agent(patient_id)
        level = result["level"]
        color = {"红色": "🔴", "橙色": "🟠", "黄色": "🟡", "绿色": "🟢"}.get(level, "⚪")
        st.markdown(f"### {color} 预警等级：{level}")
        st.markdown("**原因：**")
        for r in result["reason"]:
            st.write(f"- {r}")
        st.markdown(f"**建议：** {result['advice']}")

        with st.expander("详细评分"):
            st.json(result["details"])

with tab2:
    st.subheader("指标变化折线图")
    records = get_measurements(patient_id)
    if not records:
        st.info("暂无记录")
    else:
        df = pd.DataFrame(records)
        df["date"] = pd.to_datetime(df["date"])
        metrics = ["ferritin", "plt", "ast", "tg", "fbg", "ldh", "wbc", "esr", "crp"]
        metric_labels = {
            "ferritin": "铁蛋白 (ng/mL)",
            "plt": "血小板 (×10⁹/L)",
            "ast": "AST (U/L)",
            "tg": "甘油三酯 (mg/dL)",
            "fbg": "纤维蛋白原 (g/L)",
            "ldh": "LDH (U/L)",
            "wbc": "WBC (×10⁹/L)",
            "esr": "ESR (mm/h)",
            "crp": "CRP (mg/L)",
        }
        selected_metric = st.selectbox("选择指标", metrics, format_func=lambda x: metric_labels[x])
        fig = px.line(df, x="date", y=selected_metric, markers=True,
                      title=metric_labels[selected_metric])
        st.plotly_chart(fig, use_container_width=True)

        st.subheader("全部记录")
        st.dataframe(df)

with tab3:
    st.subheader("添加新测量记录")
    with st.form("new_measurement"):
        col1, col2, col3 = st.columns(3)
        with col1:
            date = st.date_input("日期")
            fever = st.checkbox("发热")
            fever_days = st.number_input("发热天数", min_value=0, value=0)
            spleen = st.checkbox("脾大")
        with col2:
            ferritin = st.number_input("铁蛋白 (ng/mL)", min_value=0.0, value=0.0)
            plt = st.number_input("血小板 (×10⁹/L)", min_value=0.0, value=0.0)
            ast = st.number_input("AST (U/L)", min_value=0.0, value=0.0)
            tg = st.number_input("甘油三酯 (mg/dL)", min_value=0.0, value=0.0)
        with col3:
            fbg = st.number_input("纤维蛋白原 (g/L)", min_value=0.0, value=0.0)
            ldh = st.number_input("LDH (U/L)", min_value=0.0, value=0.0)
            wbc = st.number_input("WBC (×10⁹/L)", min_value=0.0, value=0.0)
            esr = st.number_input("ESR (mm/h)", min_value=0.0, value=0.0)
            crp = st.number_input("CRP (mg/L)", min_value=0.0, value=0.0)

        cns = st.checkbox("中枢神经系统受累")
        bleeding = st.checkbox("出血现象")
        arthritis = st.checkbox("关节炎")
        notes = st.text_area("备注")

        submitted = st.form_submit_button("保存记录")
        if submitted:
            data = {
                "date": date.isoformat(),
                "fever": int(fever),
                "fever_days": fever_days,
                "spleen": int(spleen),
                "ferritin": ferritin,
                "plt": plt,
                "ast": ast,
                "tg": tg,
                "fbg": fbg,
                "ldh": ldh,
                "cns": int(cns),
                "bleeding": int(bleeding),
                "arthritis": int(arthritis),
                "wbc": wbc,
                "esr": esr,
                "crp": crp,
                "notes": notes,
            }
            add_measurement(patient_id, data)
            st.success("记录已保存")
            st.rerun()
