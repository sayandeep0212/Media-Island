import React, { useEffect, useState } from "react";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
import {
  UNIT_CATEGORIES,
  convertUnitValue,
  formatConvertedNumber,
  type UnitCategoryId,
} from "@shared/units";

export const UnitsModule: React.FC = () => {
  const [catId, setCatId] = useState<UnitCategoryId>("length");
  const [amount, setAmount] = useState("1");
  const [fromUnit, setFromUnit] = useState("km");
  const [toUnit, setToUnit] = useState("mi");
  const [currencyCache, setCurrencyCache] = useState<any>(null);

  const category = UNIT_CATEGORIES.find((c) => c.id === catId) ?? UNIT_CATEGORIES[0];

  useEffect(() => {
    setFromUnit(category.units[0]?.id ?? "");
    setToUnit(category.units[1]?.id ?? category.units[0]?.id ?? "");
  }, [catId]);

  useEffect(() => {
    if (catId === "currency" && !currencyCache) {
      window.island.currencyGet(false).then(setCurrencyCache);
    }
  }, [catId]);

  const numericVal = Number(amount);
  const result = convertUnitValue(
    catId,
    Number.isFinite(numericVal) ? numericVal : 0,
    fromUnit,
    toUnit,
    currencyCache?.rates
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
        {UNIT_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`pill-btn ${catId === c.id ? "active" : ""}`}
            onClick={() => setCatId(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 12, alignItems: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <select
            className="text-input"
            value={fromUnit}
            onChange={(e) => setFromUnit(e.target.value)}
          >
            {category.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label} ({u.symbol})
              </option>
            ))}
          </select>
          <input
            type="number"
            className="text-input"
            style={{ fontSize: 20, fontWeight: 700 }}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>

        <button
          type="button"
          className="btn-icon"
          style={{ width: 34, height: 34 }}
          onClick={() => {
            const tmp = fromUnit;
            setFromUnit(toUnit);
            setToUnit(tmp);
          }}
        >
          <ArrowLeftRight size={15} />
        </button>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <select
            className="text-input"
            value={toUnit}
            onChange={(e) => setToUnit(e.target.value)}
          >
            {category.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label} ({u.symbol})
              </option>
            ))}
          </select>
          <div
            className="text-input"
            style={{ fontSize: 20, fontWeight: 700, color: "var(--accent)", background: "rgba(255,255,255,0.03)" }}
          >
            {formatConvertedNumber(result)}
          </div>
        </div>
      </div>

      {catId === "currency" && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: "var(--muted)" }}>
          <span>
            {currencyCache?.offlineFallback
              ? "Offline cached reference rates"
              : `Updated ${currencyCache?.updatedAt ? new Date(currencyCache.updatedAt).toLocaleString() : "just now"}`}
          </span>
          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.currencyGet(true).then(setCurrencyCache)}
          >
            <RefreshCw size={11} /> Refresh Rates
          </button>
        </div>
      )}
    </div>
  );
};

export default UnitsModule;
