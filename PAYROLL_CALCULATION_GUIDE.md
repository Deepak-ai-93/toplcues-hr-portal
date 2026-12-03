# Payroll Calculation Guide (Step-by-Step Example)

This guide explains how monthly payroll is calculated in the Topclues Solutions Payroll Portal (`src/lib/payrollCalculator.ts`) using **Prakash Zinzuvadiya's July 2026** numbers as a complete worked example.

---

## 1. Field Abbreviations & Meaning

| Short Code | Full Field Name | Meaning | Type |
| --- | --- | --- | --- |
| **Sal** | Monthly Salary | Base fixed salary for the month | Base |
| **LWP** | Leave Without Pay | Unpaid leave days | Deduction |
| **CL** | Casual Leave | Casual leave days taken | Allowance / Deduction |
| **EL** | Earned Leave | Earned/Emergency leave days taken | Allowance / Deduction |
| **L-C** | Late Count | Number of late check-ins in the month | Allowance / Deduction |
| **EBH** | Extra Break Hours | Hours spent on break beyond allowed limit | Deduction |
| **ELH** | Early Leave Hours | Hours left early | Deduction |
| **E Payment** | Extra Payment | Flat bonus / reimbursement / adjustment | Addition |
| **E. Hour** | Extra Hours | Overtime hours worked | Addition |
| **Holiday work Day** | Holiday Working Days | Full/half days worked on holidays | Addition |
| **Outdoor** | Outdoor Working Days | Days worked on outdoor/client duty | Addition |
| **Holiday work Hour** | Holiday Working Hours | Extra hours worked on holidays | Addition |

---

## 2. Active Payroll Rules (`rules-v1.0`)

All values are rounded to 2 decimal places (paise) at each step.

- **Payroll Days:** Actual calendar days in the month (e.g., **July 2026 = 31 days**).
- **Per-Day Salary:** `Monthly Salary ÷ Payroll Days`
- **LWP Deduction:** `Per-Day Salary × LWP`
- **CL & EL Rule (Important):**
  - You get **2 total CL-bucket leaves per month** (`clAllowedPerMonth = 2`).
  - Up to **1 EL** (`elAllowedWithinCL = 1`) counts inside that 2-day CL bucket.
  - Any days in `(CL + min(EL, 1))` above **2** are **Excess CL** and deduct **1× Per-Day Salary** per day.
  - Any **EL beyond 1** (`EL - 1`) is **Extra EL** and deducts **1.5× Per-Day Salary** per day (`excessELMultiplier = 1.5`).
- **Late Rule (`L-C`):**
  - First **2 lates** (`lateAllowedGrace = 2`) are forgiven.
  - Every complete block of **2 lates** (`latesPerDeductionBlock = 2`) after the grace limit deducts **0.5 days** of Per-Day Salary (`latePenaltyDaysPerPair = 0.5`).
  - *Example if `L-C = 5`:* `5 - 2 = 3` chargeable lates → `floor(3 ÷ 2) = 1` block → `1 × 0.5 = 0.5` day deduction.
- **Hourly Deductions:**
  - **EBH:** `₹50` per hour
  - **ELH:** `₹50` per hour
- **Additions:**
  - **E Payment:** Flat `₹` amount added directly
  - **E. Hour:** `₹100` per hour
  - **Holiday work Day:** `1.5× Per-Day Salary` per day
  - **Outdoor work Day:** `₹500` per day
  - **Holiday work Hour:** `₹150` per hour

---

## 3. Worked Example: Prakash Zinzuvadiya (July 2026)

### Given Inputs

| Field | Value |
| --- | --- |
| **Monthly Salary (Sal)** | `₹31,000` |
| **Period / Days in Month** | `2026-07` (**31 days**) |
| **LWP** | `4` days |
| **CL** | `4` days |
| **EL** | `2` days |
| **L-C** (Late Count) | `0` |
| **EBH** (Extra Break Hours) | `0` hours |
| **ELH** (Early Leave Hours) | `14` hours |
| **E Payment** | `₹0` |
| **E. Hour** (Extra Hours) | `8` hours |
| **Holiday work Day** | `2` days |
| **Outdoor work Day** | `0.5` days |
| **Holiday work Hour** | `0` hours |

---

### Step 1: Per-Day Salary

$$\text{Per-Day Salary} = \frac{31,000}{31} = ₹1,000.00$$

---

### Step 2: Calculate Deductions

1. **LWP Deduction** (`4` days):
   $$4 \times ₹1,000.00 = ₹4,000.00$$

2. **CL & EL Deductions** (`CL = 4`, `EL = 2`):
   - **Allowed EL counted within CL bucket:** `min(2, 1) = 1`
   - **Total days competing for the 2-day CL allowance:** `CL + 1 = 4 + 1 = 5`
   - **Excess CL Days:** `max(0, 5 - 2) = 3` days
     $$\text{Excess CL Deduction} = 3 \times ₹1,000.00 = ₹3,000.00$$
   - **Extra EL Days (beyond 1 free EL slot):** `max(0, 2 - 1) = 1` day
     $$\text{Extra EL Deduction} = 1 \times ₹1,000.00 \times 1.5 = ₹1,500.00$$

   > **Why both Excess CL and Extra EL?**
   > Think of the 2 EL days like this:
   > - **1st EL** goes into your 2-day monthly leave allowance (`4 CL + 1 EL = 5` days used out of `2` allowed → **3 excess days** at `1×`).
   > - **2nd EL** exceeds the 1-EL limit, so it is penalized separately at **`1.5×`** per-day salary.

3. **Late Deduction (`L-C = 0`):**
   - `max(0, 0 - 2) = 0` → `0` chargeable days → **`₹0.00`**

4. **Extra Break Hours (`EBH = 0`):**
   - `0 × ₹50 =` **`₹0.00`**

5. **Early Leave Hours (`ELH = 14`):**
   - `14 × ₹50 =` **`₹700.00`**

#### Total Deductions

$$₹4,000.00 + ₹3,000.00 + ₹1,500.00 + ₹0.00 + ₹0.00 + ₹700.00 = \mathbf{₹9,200.00}$$

---

### Step 3: Calculate Additions

1. **Extra Payment (`E Payment = 0`):** **`₹0.00`**
2. **Extra Hours (`E. Hour = 8`):**
   - `8 × ₹100 =` **`₹800.00`**
3. **Holiday Working Days (`Holiday work Day = 2`):**
   - `2 × ₹1,000.00 × 1.5 =` **`₹3,000.00`**
4. **Outdoor Working Days (`Outdoor = 0.5`):**
   - `0.5 × ₹500 =` **`₹250.00`**
5. **Holiday Working Hours (`Holiday work Hour = 0`):**
   - `0 × ₹150 =` **`₹0.00`**

#### Gross Additions

$$₹0.00 + ₹800.00 + ₹3,000.00 + ₹250.00 + ₹0.00 = \mathbf{₹4,050.00}$$

---

### Step 4: Final Net Salary

$$\text{Gross Earnings} = \text{Monthly Salary} + \text{Gross Additions} = ₹31,000.00 + ₹4,050.00 = \mathbf{₹35,050.00}$$

$$\text{Net Salary} = \max(0, \text{Gross Earnings} - \text{Total Deductions}) = ₹35,050.00 - ₹9,200.00 = \mathbf{₹25,850.00}$$

---

## 4. Quick Summary Table

| Component | Amount |
| --- | ---: |
| Base Monthly Salary | ₹31,000.00 |
| (+) Extra Hours (`8 hrs × ₹100`) | ₹800.00 |
| (+) Holiday Work Days (`2 days × ₹1,000 × 1.5`) | ₹3,000.00 |
| (+) Outdoor Work Days (`0.5 days × ₹500`) | ₹250.00 |
| **Gross Earnings** | **₹35,050.00** |
| (-) LWP (`4 days × ₹1,000`) | -₹4,000.00 |
| (-) Excess CL (`3 days × ₹1,000`) | -₹3,000.00 |
| (-) Extra EL (`1 day × ₹1,000 × 1.5`) | -₹1,500.00 |
| (-) Early Leave (`14 hrs × ₹50`) | -₹700.00 |
| **Total Deductions** | **-₹9,200.00** |
| **Net Payable Salary** | **₹25,850.00** |
