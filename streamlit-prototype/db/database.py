import sqlite3
import os
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "..", "sjia_mas.db")


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS patients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        age INTEGER,
        sex TEXT,
        diagnosis TEXT,
        created_at TEXT
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS measurements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        date TEXT,
        fever INTEGER DEFAULT 0,
        fever_days INTEGER DEFAULT 0,
        spleen INTEGER DEFAULT 0,
        ferritin REAL,
        plt REAL,
        ast REAL,
        tg REAL,
        fbg REAL,
        ldh REAL,
        cns INTEGER DEFAULT 0,
        bleeding INTEGER DEFAULT 0,
        arthritis INTEGER DEFAULT 0,
        wbc REAL,
        esr REAL,
        crp REAL,
        notes TEXT,
        FOREIGN KEY(patient_id) REFERENCES patients(id)
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER,
        measurement_id INTEGER,
        level TEXT,
        reason TEXT,
        created_at TEXT
    )
    """)

    conn.commit()
    conn.close()
    print("数据库初始化完成:", os.path.abspath(DB_PATH))


def add_patient(name, age, sex, diagnosis=""):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO patients (name, age, sex, diagnosis, created_at) VALUES (?, ?, ?, ?, ?)",
        (name, age, sex, diagnosis, datetime.now().isoformat()),
    )
    pid = cur.lastrowid
    conn.commit()
    conn.close()
    return pid


def add_measurement(patient_id, data: dict):
    conn = get_conn()
    cur = conn.cursor()
    cols = [
        "patient_id", "date", "fever", "fever_days", "spleen",
        "ferritin", "plt", "ast", "tg", "fbg", "ldh",
        "cns", "bleeding", "arthritis", "wbc", "esr", "crp", "notes",
    ]
    values = [patient_id] + [data.get(c) for c in cols[1:]]
    placeholders = ",".join(["?"] * len(cols))
    cur.execute(f"INSERT INTO measurements ({','.join(cols)}) VALUES ({placeholders})", values)
    mid = cur.lastrowid
    conn.commit()
    conn.close()
    return mid


def get_measurements(patient_id):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "SELECT * FROM measurements WHERE patient_id=? ORDER BY date ASC",
        (patient_id,),
    )
    rows = [dict(r) for r in cur.fetchall()]
    conn.close()
    return rows


def add_alert(patient_id, measurement_id, level, reason):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO alerts (patient_id, measurement_id, level, reason, created_at) VALUES (?, ?, ?, ?, ?)",
        (patient_id, measurement_id, level, reason, datetime.now().isoformat()),
    )
    conn.commit()
    conn.close()


def get_alerts(patient_id):
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "SELECT * FROM alerts WHERE patient_id=? ORDER BY created_at DESC",
        (patient_id,),
    )
    rows = [dict(r) for r in cur.fetchall()]
    conn.close()
    return rows



def get_patients():
    conn = get_conn()
    cur = conn.cursor()
    cur.execute("SELECT * FROM patients ORDER BY id DESC")
    rows = [dict(r) for r in cur.fetchall()]
    conn.close()
    return rows
