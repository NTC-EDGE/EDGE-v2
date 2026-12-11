"use client";

import React, { useState } from "react";
import { Play, Loader2, CheckCircle2, Sparkles } from "lucide-react";
import {
  ConnectedFormFieldSummaryDto,
  SimulatedFeeCalculationResultDto,
  SimulateVariantComputationPayload,
} from "@edge/api";
import { Button } from "@/components/ui/button";
import { useFeesService } from "@/services/feesService";

export interface FeeComputationSimulatorPanelProps {
  serviceVariantId: string;
  connectedFormFields: ConnectedFormFieldSummaryDto[];
}

export function FeeComputationSimulatorPanel({
  serviceVariantId,
  connectedFormFields,
}: FeeComputationSimulatorPanelProps) {
  const { simulateVariantComputation } = useFeesService();

  const [stationClassCode, setStationClassCode] = useState("");
  const [powerWatts, setPowerWatts] = useState("");
  const [operationMode, setOperationMode] = useState("");
  const [transmissionMode, setTransmissionMode] = useState("");
  const [amateurClass, setAmateurClass] = useState("");
  const [modificationScope, setModificationScope] = useState("");
  const [validityYears, setValidityYears] = useState("1");
  const [noOfUnits, setNoOfUnits] = useState("1");
  const [noOfChannels, setNoOfChannels] = useState("1");
  const [noOfCopies, setNoOfCopies] = useState("1");
  const [bandwidthKHz, setBandwidthKHz] = useState("");
  const [spectrumAreaTier, setSpectrumAreaTier] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});

  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SimulatedFeeCalculationResultDto | null>(null);

  const selectableFormFields = connectedFormFields.filter(
    (f) => f.options.length > 0 && f.fieldType !== "repeater"
  );

  const handleRunSimulation = async () => {
    setRunning(true);
    setErrorMsg(null);

    const parsedWatts = powerWatts.trim() !== "" ? Number(powerWatts) : null;
    const parsedBw = bandwidthKHz.trim() !== "" ? Number(bandwidthKHz) : null;

    const payload: SimulateVariantComputationPayload = {
      stationClassCode: stationClassCode || null,
      powerWatts: parsedWatts !== null && Number.isFinite(parsedWatts) && parsedWatts > 0 ? parsedWatts : null,
      operationMode: operationMode || null,
      transmissionMode: transmissionMode || null,
      amateurClass: amateurClass || null,
      modificationScope: modificationScope || null,
      validityYears: Math.max(0, Number.parseInt(validityYears, 10) || 1),
      noOfUnits: Math.max(1, Number.parseInt(noOfUnits, 10) || 1),
      noOfChannels: Math.max(1, Number.parseInt(noOfChannels, 10) || 1),
      noOfCopies: Math.max(1, Number.parseInt(noOfCopies, 10) || 1),
      bandwidthKHz: parsedBw !== null && Number.isFinite(parsedBw) && parsedBw > 0 ? parsedBw : null,
      spectrumAreaTier: spectrumAreaTier || null,
      expirationDate: expirationDate ? `${expirationDate}T00:00:00Z` : null,
      fieldValuesById: customFieldValues,
    };

    try {
      const res = await simulateVariantComputation(serviceVariantId, payload);
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Simulation failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Station Class</label>
            <select
              value={stationClassCode}
              onChange={(e) => setStationClassCode(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">Any / Default</option>
              <option value="FX">FX (Fixed)</option>
              <option value="FB">FB (Land Base)</option>
              <option value="FX/FB">FX/FB</option>
              <option value="ML">ML (Land Mobile)</option>
              <option value="P">P (Portable)</option>
              <option value="RT">RT (Repeater)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Power (Watts)</label>
            <input
              type="number"
              min={0}
              placeholder="e.g. 50"
              value={powerWatts}
              onChange={(e) => setPowerWatts(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Mode</label>
            <select
              value={operationMode}
              onChange={(e) => setOperationMode(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">Any / Default</option>
              <option value="Simplex">Simplex</option>
              <option value="Duplex">Duplex</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Transmission</label>
            <select
              value={transmissionMode}
              onChange={(e) => setTransmissionMode(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">Any / Default</option>
              <option value="CW">Radiotelegraphy (CW)</option>
              <option value="HF Telephony">HF Telephony</option>
              <option value="VHF Telephony">VHF Telephony</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Amateur Class</label>
            <select
              value={amateurClass}
              onChange={(e) => setAmateurClass(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">Any / Default</option>
              <option value="Class A">Class A</option>
              <option value="Class B">Class B</option>
              <option value="Class C">Class C</option>
              <option value="Class D">Class D</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Mod Scope</label>
            <select
              value={modificationScope}
              onChange={(e) => setModificationScope(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">Technical (with CPF)</option>
              <option value="Administrative">Administrative Only</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Years / Units / Ch</label>
            <div className="grid grid-cols-3 gap-1">
              <input
                type="number"
                min={0}
                title="Years"
                value={validityYears}
                onChange={(e) => setValidityYears(e.target.value)}
                className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
              <input
                type="number"
                min={1}
                title="Units"
                value={noOfUnits}
                onChange={(e) => setNoOfUnits(e.target.value)}
                className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
              <input
                type="number"
                min={1}
                title="Channels"
                value={noOfChannels}
                onChange={(e) => setNoOfChannels(e.target.value)}
                className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Expiry Date</label>
            <input
              type="date"
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Bandwidth (kHz)</label>
            <input
              type="number"
              min={0}
              placeholder="Optional SUF"
              value={bandwidthKHz}
              onChange={(e) => setBandwidthKHz(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Area Tier (SUF)</label>
            <select
              value={spectrumAreaTier}
              onChange={(e) => setSpectrumAreaTier(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="">All Other Areas</option>
              <option value="Metro Manila / NCR">Metro Manila / NCR</option>
              <option value="Highly Urbanized City">Highly Urbanized City</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Copies / Pages</label>
            <input
              type="number"
              min={1}
              value={noOfCopies}
              onChange={(e) => setNoOfCopies(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        {selectableFormFields.length > 0 && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="text-[11px] font-semibold text-slate-500 mb-2">
              Connected Form Fields (Optional Custom Overrides)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {selectableFormFields.slice(0, 6).map((field) => (
                <div key={field.fieldId} className="space-y-0.5">
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 truncate block">
                    {field.label}
                  </label>
                  <select
                    value={customFieldValues[field.fieldId] ?? ""}
                    onChange={(e) =>
                      setCustomFieldValues((prev) => ({
                        ...prev,
                        [field.fieldId]: e.target.value,
                      }))
                    }
                    className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  >
                    <option value="">Default</option>
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            onClick={handleRunSimulation}
            disabled={running}
            className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-4"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Play className="w-3.5 h-3.5 mr-1.5" />}
            Run Simulation
          </Button>
        </div>
      </div>

      {errorMsg !== null && (
        <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {result !== null && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/40 border-b border-emerald-200/70 dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              {result.matchedRuleName ? (
                <span className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Matched: {result.matchedRuleName}
                </span>
              ) : (
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  Statutory Fallback Calculation
                </span>
              )}
            </div>
            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm">
              Total: ₱{result.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
            {result.formulaApplied}
          </div>

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                <th className="py-2 px-3">Code</th>
                <th className="py-2 px-3">Particular</th>
                <th className="py-2 px-3">Basis</th>
                <th className="py-2 px-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {result.lineItems.map((li, idx) => (
                <tr key={idx}>
                  <td className="py-2 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">{li.itemCode}</td>
                  <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">{li.particular}</td>
                  <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{li.calculationNote ?? "—"}</td>
                  <td className="py-2 px-3 text-right font-mono font-bold">
                    ₱{li.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
