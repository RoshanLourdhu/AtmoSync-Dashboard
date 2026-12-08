# AtmoSync — Phase 6B Application Control Compatibility Investigation

**Date:** 2026-12-03  
**Repository:** `D:\Infotach Internship\Project-1-AtmoSync`

---

## 1. Confirmed Root Cause vs. Ruled-Out Causes

### Confirmed Cause
- **Windows Smart App Control (SAC) / Code Integrity Policy Enforcement (`VerifiedAndReputablePolicyState = 1`):**
  - Registry `HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy\VerifiedAndReputablePolicyState` is **`1`** (Enforced).
  - `Microsoft-Windows-CodeIntegrity/Operational` Event Log (`Event ID 3077`) explicitly records:
    > `Code Integrity determined that a process (\Device\HarddiskVolume3\Users\ROSHAN\AppData\Local\Programs\Python\Python311\python.exe) attempted to load \Device\HarddiskVolume5\Infotach Internship\Project-1-AtmoSync\.venv\Scripts\dbt.exe that did not meet the Enterprise signing level requirements or violated code integrity policy (Policy ID:{0283ac0f-fff1-49ae-ada1-8a933130cad6}).`
  - **Why `python.exe` runs while the 4 binaries fail:** `.venv\Scripts\python.exe` carries a valid Authenticode signature from **Python Software Foundation**, whereas all 4 blocked binaries have **`Status: NotSigned`**.

### Ruled-Out Causes (Verified)
- **NOT package incompatibility or architecture mismatch:** Python `3.11.9` (`AMD64 / WindowsPE`) matches `cp311-win_amd64` wheels, and Node.js `v24.14.1` (`x64`) matches `win32-x64-msvc`.
- **NOT corrupted dependencies:** `.\.venv\Scripts\python.exe -m pip check` returned **`No broken requirements found.`**

---

## 2. Python, Node.js & Dependency Versions

| Runtime / Package | Installed Version | Integrity / Compatibility |
| :--- | :--- | :--- |
| Python | `3.11.9` (`64bit, WindowsPE`, `AMD64`) | Signed (`Python Software Foundation`), `Valid` |
| `snowflake-connector-python` | `5.2.0` | `pip check` OK |
| `confluent-kafka` | `2.16.2` | `pip check` OK |
| `dbt-core` | `1.13.0b1` | `pip check` OK |
| `dbt-snowflake` | `1.12.5` | `pip check` OK |
| Node.js / npm | `v24.14.1` / `11.11.0` (`x64`) | Compatible |
| `vite` | `5.4.21` | Installed in `frontend/node_modules` |

---

## 3. Administrator-Ready Blocked Binary Inventory

| Component | Exact File Path | Size (Bytes) | SHA-256 | Authenticode Status |
| :--- | :--- | ---: | :--- | :--- |
| **dbt CLI Wrapper** | `D:\Infotach Internship\Project-1-AtmoSync\.venv\Scripts\dbt.exe` | `108,361` | `375BA2E17E5D17D3191C19041AF8D4ACDB0619EF1F1DE94128DDB0B99900C783` | `NotSigned` |
| **Snowflake Native Core** | `D:\Infotach Internship\Project-1-AtmoSync\.venv\Lib\site-packages\snowflake\connector\_core\sf_core_python.cp311-win_amd64.pyd` | `29,498,880` | `F543F861F6969A309FE5055316DDFE488F4262523021CE21772E24E17A199DB6` | `NotSigned` |
| **Kafka C Extension** | `D:\Infotach Internship\Project-1-AtmoSync\.venv\Lib\site-packages\confluent_kafka\cimpl.cp311-win_amd64.pyd` | `232,960` | `205CB6FBDDAFEBCB8B36262868F3F01F10E993F70F7A67F3A30E85B394D38F45` | `NotSigned` |
| **Rollup Native Binary** | `D:\Infotach Internship\Project-1-AtmoSync\frontend\node_modules\@rollup\rollup-win32-x64-msvc\rollup.win32-x64-msvc.node` | `2,825,728` | `6A7ABABBAEC7F0CB516CC35C5EF8745D8CD2C5BF1DBF4C2BA689B79FBB92C3ED` | `NotSigned` |

*(Comparison: `.venv\Scripts\python.exe`, `274,712` bytes, SHA-256 `21BB438C0D4A6F1F164B9A646F6EE000340185E5871180AEC06DB8D3F07C0082`, `Status: Valid`, Signer: `Python Software Foundation`.)*

---

## 4. Safe, Administrator-Approved Recovery Options

1. **Option A — Run Python Pipeline & Frontend Inside Approved Linux/Docker Containers (Recommended when Smart App Control remains enforced on Windows):**
   - Windows Smart App Control (`VerifiedAndReputablePolicyState = 1`) does not permit unsigned local `.pyd`/`.node`/`.exe` binaries on the host unless signed or excluded by WDAC supplemental policy. Running the Python ingestion/dbt/FastAPI and Node/Vite build inside Linux Docker containers (alongside `atmosync-kafka` and `dashboard-superset-1`) avoids modifying host security policies completely.
2. **Option B — Administrator WDAC Supplemental Policy / Code-Signing Approval:**
   - An IT/Security administrator can create a signed WDAC supplemental policy trusting the exact SHA-256 hashes (or internal code-signing certificate) for the 4 verified binaries in Section 3.
   - *(Note: On Windows 11 consumer Smart App Control, toggling SAC off is irreversible without a Windows clean install/reset — only an administrator/owner should make that OS policy decision.)*
3. **Official Package Verification / Reinstall Commands (Only if needed after policy approval):**
   ```powershell
   # Verify Python environment integrity
   .\.venv\Scripts\python.exe -m pip check

   # Reinstall official PyPI wheels if ever corrupted
   .\.venv\Scripts\python.exe -m pip install --force-reinstall --no-cache-dir snowflake-connector-python==5.2.0 confluent-kafka==2.16.2
   ```

---

## 5. Exact Recovery Verification Commands (Post-Approval)

```powershell
cd "D:\Infotach Internship\Project-1-AtmoSync"
powershell -ExecutionPolicy Bypass -File .\scripts\stop_atmosync.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\start_atmosync.ps1

# Verify frontend production build
cd "D:\Infotach Internship\Project-1-AtmoSync\frontend"
npm run build
```

## 6. Unresolved Blockers
- Host Windows Smart App Control (`VerifiedAndReputablePolicyState = 1`, Policy `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`) remains active, keeping `dbt.exe`, `sf_core_python.cp311-win_amd64.pyd`, `cimpl.cp311-win_amd64.pyd`, and `rollup.win32-x64-msvc.node` blocked on the Windows host.
