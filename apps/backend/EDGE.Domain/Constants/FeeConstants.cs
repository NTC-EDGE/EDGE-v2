namespace EDGE.Domain.Constants;

/// <summary>
/// Domain constants for fee calculation codes, standard formulas, statutory default amounts, and surcharge rules.
/// </summary>
public static class FeeConstants
{
    public static class Codes
    {
        public const string Roc = "ROC";
        public const string Dst = "DST";
        public const string Modification = "MOD";
        public const string FilingFee = "FF";
        public const string ApplicationFee = "AF";
        public const string Seminar = "SEM";
        public const string Registration = "REG";
        public const string AnnualRegistration1 = "ARF1";
        public const string AnnualRegistration2 = "ARF2";
        public const string FirstCopy = "FC";
        public const string SucceedingCopies = "SC";
        public const string Duplicate = "DUP";
        public const string PossessPermit = "POSS_PERMIT";
        public const string License = "LIC";
        public const string Permit = "PERMIT";
        public const string Exam = "EXAM";
        public const string Accreditation = "ACCRED";
        public const string Surcharge = "SUR";
        public const string Request = "REQ_FEE";
        public const string NoFee = "NO_FEE";
        public const string DefaultBase = "FEE_BASE";

        // Permits-specific codes
        public const string Purchase = "PUR";
        public const string Possess = "POS";
        public const string SellTransfer = "STF";
        public const string PermitFee = "PF";
        public const string InspectionFee = "IF";
        public const string Demo = "DEMO";
        public const string PermitToTransport = "PTR";
        public const string SpecialPermit = "SP";
        public const string LicenseFee = "LF";
        public const string ConstructionPermit = "CPF";
        public const string SpectrumUsage = "SUF";
        public const string SurchargeSuf = "SUR_SUF";

        // 3rd Edition (July 1, 2026) Regional Office additional statutory codes
        public const string DeletionCert = "CERT";
        public const string ImportPermit = "IMP";
        public const string ExemptionCert = "EXEMPT";
        public const string StatusCert = "STATUS";

        /// <summary>
        /// Normalizes any fee code or fee name (including legacy or synonymous codes such as
        /// FILING_FEE, INSP_FEE, LIC, LIC_RIGHTS_FEE, PERMIT, PERMIT_ISSUE_FEE, POSS_PERMIT,
        /// EXAM_REG_FEE, SURCHARGE_LATE_FEE) to its single canonical statutory code so that
        /// identical fees with different codes are never treated as separate fees.
        /// </summary>
        public static string NormalizeCanonicalCode(string? rawCode, string? rawName = null)
        {
            var code = (rawCode ?? string.Empty).Trim().ToUpperInvariant();
            switch (code)
            {
                case "FF":
                case "FILING_FEE":
                case "BULK_FILING_FEE":
                case "FILING":
                    return FilingFee;

                case "AF":
                case "APP_FEE":
                case "APPLICATION_FEE":
                    return ApplicationFee;

                case "IF":
                case "INSP_FEE":
                case "INSPECTION_FEE":
                    return InspectionFee;

                case "LF":
                case "LIC":
                case "LIC_RIGHTS_FEE":
                case "LICENSE_FEE":
                    return LicenseFee;

                case "PF":
                case "PERMIT":
                case "PERMIT_ISSUE_FEE":
                case "PERMIT_FEE":
                    return PermitFee;

                case "POS":
                case "POSS_PERMIT":
                case "POSSESS_PERMIT":
                case "POSSESS_FEE":
                    return Possess;

                case "PUR":
                case "PURCHASE_PERMIT":
                case "PURCHASE_FEE":
                    return Purchase;

                case "STF":
                case "SELL_TRANSFER":
                case "SELL_TRANSFER_FEE":
                    return SellTransfer;

                case "EXAM":
                case "EXF":
                case "EXAM_REG_FEE":
                case "EXAM_FEE":
                case "EXAMFEE":
                    return Exam;

                case "SUR_SUF":
                case "SUF_SURCHARGE":
                case "SURCHARGE_SUF":
                    return SurchargeSuf;

                case "SUR":
                case "SUR_RSL":
                case "SURCHARGE":
                case "SURCHARGE_LATE_FEE":
                    return Surcharge;

                case "CERT":
                case "DELETION_CERT":
                    return DeletionCert;

                case "IMP":
                case "IMPORT_PERMIT":
                    return ImportPermit;

                case "EXEMPT":
                case "EXEMPTION_CERT":
                    return ExemptionCert;

                case "STATUS":
                case "STATUS_CERT":
                    return StatusCert;

                case "DST":
                case "DOC_STAMP_TAX":
                case "DST_FEE":
                    return Dst;

                case "MOD":
                case "MOD_FEE":
                case "MODIFICATION_FEE":
                    return Modification;

                case "ROC":
                case "ROC_FEE":
                    return Roc;

                case "SEM":
                case "SEMINAR_FEE":
                    return Seminar;

                case "REG":
                case "REG_FEE":
                case "REGISTRATION_FEE":
                    return Registration;

                case "DUP":
                case "DUP_FEE":
                case "DUPLICATE_FEE":
                    return Duplicate;

                case "CPF":
                case "CONST_PERMIT_FEE":
                case "CPF_FEE":
                    return ConstructionPermit;

                case "SUF":
                case "SPECTRUM_FEE":
                case "SUF_FEE":
                    return SpectrumUsage;

                case "PTR":
                case "TRANSPORT_FEE":
                    return PermitToTransport;

                case "DEMO":
                case "DEMO_FEE":
                    return Demo;

                case "SP":
                case "SPECIAL_PERMIT":
                case "SPECIAL_PERMIT_FEE":
                    return SpecialPermit;

                case "ACCRED":
                case "ACCREDITATION_FEE":
                    return Accreditation;

                case "REQ_FEE":
                case "REQUEST_FEE":
                    return Request;
            }

            if (!string.IsNullOrWhiteSpace(rawName))
            {
                var name = rawName.Trim();
                if (name.Contains("Exam", System.StringComparison.OrdinalIgnoreCase)) return Exam;
                if (name.Equals("Filing Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Filling Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Filing & Application Processing", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Filing & Processing", System.StringComparison.OrdinalIgnoreCase)) return FilingFee;
                if (name.Equals("Application Fee", System.StringComparison.OrdinalIgnoreCase)) return ApplicationFee;
                if (name.Equals("Inspection Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Technical Site Inspection", System.StringComparison.OrdinalIgnoreCase)) return InspectionFee;
                if (name.Equals("License Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Radio Station License", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Spectrum & License Rights", System.StringComparison.OrdinalIgnoreCase)) return LicenseFee;
                if (name.Equals("Permit Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Permit & Certificate Issuance", System.StringComparison.OrdinalIgnoreCase)) return PermitFee;
                if (name.Equals("Possess Permit Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Permit to Possess/Storage", System.StringComparison.OrdinalIgnoreCase)) return Possess;
                if (name.Equals("Purchase Permit Fee", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Equals("Permit to Purchase", System.StringComparison.OrdinalIgnoreCase)) return Purchase;
                if (name.Equals("Sell/Transfer Permit Fee", System.StringComparison.OrdinalIgnoreCase)) return SellTransfer;
                if (name.Contains("Documentary Stamp Tax", System.StringComparison.OrdinalIgnoreCase)) return Dst;
                if (name.Equals("Modification Fee", System.StringComparison.OrdinalIgnoreCase)) return Modification;
                if (name.Contains("Radio Operator Certificate", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Radio Operator's Cert", System.StringComparison.OrdinalIgnoreCase)) return Roc;
                if (name.Equals("Seminar Fee", System.StringComparison.OrdinalIgnoreCase)) return Seminar;
                if (name.Equals("Registration Fee", System.StringComparison.OrdinalIgnoreCase)) return Registration;
                if (name.Equals("Duplicate Copy Fee", System.StringComparison.OrdinalIgnoreCase)) return Duplicate;
                if (name.Equals("Construction Permit Fee", System.StringComparison.OrdinalIgnoreCase)) return ConstructionPermit;
                if (name.Contains("SUF Surcharge", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Spectrum User Fee Surcharge", System.StringComparison.OrdinalIgnoreCase)) return SurchargeSuf;
                if (name.Contains("Spectrum User", System.StringComparison.OrdinalIgnoreCase)) return SpectrumUsage;
                if (name.Contains("Surcharge", System.StringComparison.OrdinalIgnoreCase) ||
                    name.Contains("Fines/Penalties", System.StringComparison.OrdinalIgnoreCase)) return Surcharge;
                if (name.Contains("Deletion Cert", System.StringComparison.OrdinalIgnoreCase)) return DeletionCert;
                if (name.Contains("Permit to Import", System.StringComparison.OrdinalIgnoreCase)) return ImportPermit;
                if (name.Contains("Certificate of Exemption", System.StringComparison.OrdinalIgnoreCase)) return ExemptionCert;
                if (name.Contains("Status Certification", System.StringComparison.OrdinalIgnoreCase)) return StatusCert;
            }

            return string.IsNullOrEmpty(code) ? "FEE" : code;
        }
    }

    /// <summary>
    /// Statutory fee formula variable tokens, placeholders, keywords, and helper inspection methods.
    /// </summary>
    public static class FormulaTokens
    {
        // Bracketed Placeholders
        public const string PlaceholderRate = "{RATE}";
        public const string PlaceholderYears = "{YEARS}";
        public const string PlaceholderYr = "{YR}";
        public const string PlaceholderUnits = "{UNITS}";
        public const string PlaceholderUnit = "{UNIT}";
        public const string PlaceholderChannels = "{CHANNELS}";
        public const string PlaceholderChUnit = "{CH_UNIT}";
        public const string PlaceholderPages = "{PAGES}";
        public const string PlaceholderCopy = "{COPY}";
        public const string PlaceholderAdditionalServices = "{NAS}";
        public const string PlaceholderDst = "{DST}";
        public const string PlaceholderSurcharge = "{SUR}";

        // Unbracketed Variable Identifiers
        public const string VarRate = "RATE";
        public const string VarYears = "YEARS";
        public const string VarYr = "YR";
        public const string VarUnits = "UNITS";
        public const string VarUnit = "UNIT";
        public const string VarChannels = "CHANNELS";
        public const string VarChUnit = "CH_UNIT";
        public const string VarPages = "PAGES";
        public const string VarCopy = "COPY";
        public const string VarAdditionalServices = "NAS";
        public const string VarDst = "DST";
        public const string VarSurcharge = "SUR";

        // Standard Assignment Target
        public const string DefaultTarget = "TOTAL";

        // Recognized Statutory Acronyms
        public static readonly IReadOnlyList<string> KnownFeeAcronyms = new[]
        {
            Codes.Roc, Codes.LicenseFee, Codes.PermitFee, Codes.Purchase, Codes.Possess,
            Codes.SellTransfer, Codes.Registration, Codes.Demo, Codes.PermitToTransport,
            Codes.SpecialPermit, Codes.ConstructionPermit, Codes.SpectrumUsage,
            Codes.AnnualRegistration1, Codes.AnnualRegistration2, Codes.FilingFee,
            Codes.ApplicationFee, Codes.Seminar, Codes.Modification, Codes.Duplicate,
            Codes.FirstCopy, Codes.SucceedingCopies,
            Codes.Exam, "EXF", Codes.Accreditation, Codes.License, Codes.Permit, Codes.Request,
            Codes.InspectionFee, Codes.DeletionCert, Codes.ImportPermit, Codes.ExemptionCert, Codes.StatusCert
        };

        public static bool HasYears(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            (formula.Contains(VarYears, StringComparison.OrdinalIgnoreCase) || formula.Contains(VarYr, StringComparison.OrdinalIgnoreCase));

        public static bool HasUnits(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            (formula.Contains(VarUnits, StringComparison.OrdinalIgnoreCase) || formula.Contains(VarUnit, StringComparison.OrdinalIgnoreCase));

        public static bool HasChannels(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            (formula.Contains(VarChannels, StringComparison.OrdinalIgnoreCase) || formula.Contains(VarChUnit, StringComparison.OrdinalIgnoreCase));

        public static bool HasPages(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            (formula.Contains(VarPages, StringComparison.OrdinalIgnoreCase) || formula.Contains(VarCopy, StringComparison.OrdinalIgnoreCase));

        public static bool HasSurcharge(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            formula.Contains(VarSurcharge, StringComparison.OrdinalIgnoreCase);

        public static bool HasDst(string? formula) =>
            !string.IsNullOrWhiteSpace(formula) &&
            formula.Contains(VarDst, StringComparison.OrdinalIgnoreCase);

        /// <summary>
        /// Determines whether a specific fee code is multiplied by years (YR / YEARS) according to the formula.
        /// One-time administrative/exam fees (EXAM, FF, AF, SEM, MOD, DUP, FC, SC, PUR, POS, STF, CPF, PTR, DEMO, DST, SUR)
        /// never multiply by years unless explicitly attached to a (YR) factor in the formula.
        /// </summary>
        public static bool FeeUsesYears(
            string? formula,
            string? feeCode,
            string? feeName = null,
            bool formExplicitlyAsksForYears = false)
        {
            var canonical = Codes.NormalizeCanonicalCode(feeCode, feeName);

            if (canonical == Codes.Dst || canonical == Codes.Surcharge || canonical == Codes.SurchargeSuf)
            {
                return false;
            }

            if (!string.IsNullOrWhiteSpace(formula))
            {
                var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;

                if (HasYears(formula))
                {
                    if (rhs.Contains(PlaceholderYears, StringComparison.OrdinalIgnoreCase) ||
                        rhs.Contains(PlaceholderYr, StringComparison.OrdinalIgnoreCase) ||
                        rhs.Contains(VarRate, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }

                    var candidateTokens = GetCandidateTokens(canonical);

                    var terms = SplitAdditiveTerms(rhs);
                    var foundTokenInFormula = false;
                    foreach (var term in terms)
                    {
                        if (TermContainsAnyToken(term, candidateTokens))
                        {
                            foundTokenInFormula = true;
                            if (HasYears(term))
                            {
                                return true;
                            }
                        }
                    }

                    if (foundTokenInFormula)
                    {
                        return false;
                    }
                }
                else if (formExplicitlyAsksForYears)
                {
                    // If the Form Builder explicitly asks for "No. of Years" on a service whose formula
                    // did not originally include (YR), apply the years multiplier to primary fees
                    // (excluding administrative filing/application/seminar fees).
                    return canonical != Codes.FilingFee &&
                           canonical != Codes.ApplicationFee &&
                           canonical != Codes.Seminar;
                }
                else
                {
                    return false;
                }
            }

            if (formExplicitlyAsksForYears &&
                canonical != Codes.FilingFee &&
                canonical != Codes.ApplicationFee &&
                canonical != Codes.Seminar)
            {
                return true;
            }

            switch (canonical)
            {
                case Codes.Exam:
                case Codes.FilingFee:
                case Codes.ApplicationFee:
                case Codes.Seminar:
                case Codes.Modification:
                case Codes.Duplicate:
                case Codes.FirstCopy:
                case Codes.SucceedingCopies:
                case Codes.Purchase:
                case Codes.Possess:
                case Codes.SellTransfer:
                case Codes.ConstructionPermit:
                case Codes.PermitToTransport:
                case Codes.Demo:
                case Codes.Request:
                case Codes.DeletionCert:
                case Codes.ImportPermit:
                case Codes.ExemptionCert:
                case Codes.StatusCert:
                    return false;
            }

            return canonical == Codes.Roc ||
                   canonical == Codes.LicenseFee ||
                   canonical == Codes.PermitFee ||
                   canonical == Codes.InspectionFee ||
                   canonical == Codes.SpectrumUsage ||
                   canonical == Codes.Accreditation ||
                   canonical == Codes.AnnualRegistration1 ||
                   canonical == Codes.AnnualRegistration2 ||
                   HasYears(formula);
        }

        /// <summary>
        /// Determines whether a specific fee code is multiplied by units (UNIT / UNITS / CH_UNIT)
        /// in the given formula. Flat administrative fees (e.g. AF in AF + (REG)(UNIT) + DST, or FF in FF + (LF)(YR))
        /// return false unless their specific additive term contains UNIT/UNITS/CH_UNIT.
        /// </summary>
        public static bool FeeUsesUnits(string? formula, string? feeCode, string? feeName = null)
        {
            var canonical = Codes.NormalizeCanonicalCode(feeCode, feeName);
            if (canonical == Codes.Dst || canonical == Codes.Surcharge || canonical == Codes.SurchargeSuf)
            {
                return false;
            }

            if (!string.IsNullOrWhiteSpace(formula))
            {
                var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;
                if (rhs.Contains(PlaceholderUnits, StringComparison.OrdinalIgnoreCase) ||
                    rhs.Contains(PlaceholderUnit, StringComparison.OrdinalIgnoreCase) ||
                    rhs.Contains(VarRate, StringComparison.OrdinalIgnoreCase))
                {
                    return HasUnits(rhs) || HasChannels(rhs);
                }

                var candidateTokens = GetCandidateTokens(canonical);
                var terms = SplitAdditiveTerms(rhs);
                var foundToken = false;
                foreach (var term in terms)
                {
                    if (TermContainsAnyToken(term, candidateTokens))
                    {
                        foundToken = true;
                        if (HasUnits(term) || HasChannels(term))
                        {
                            return true;
                        }
                    }
                }

                if (foundToken)
                {
                    return false;
                }
            }

            // Fallback when no formula is present: unit-based permits/registrations/transport/demo multiply by units
            return canonical == Codes.Purchase ||
                   canonical == Codes.Possess ||
                   canonical == Codes.SellTransfer ||
                   canonical == Codes.Registration ||
                   canonical == Codes.PermitToTransport ||
                   canonical == Codes.Demo;
        }

        /// <summary>
        /// Determines whether a specific fee code is multiplied by channels (CHANNELS / CH_UNIT)
        /// in the given formula.
        /// </summary>
        public static bool FeeUsesChannels(string? formula, string? feeCode, string? feeName = null)
        {
            var canonical = Codes.NormalizeCanonicalCode(feeCode, feeName);
            if (canonical == Codes.Dst || canonical == Codes.Surcharge || canonical == Codes.SurchargeSuf)
            {
                return false;
            }

            if (!string.IsNullOrWhiteSpace(formula))
            {
                var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;
                if (rhs.Contains(PlaceholderChannels, StringComparison.OrdinalIgnoreCase) ||
                    rhs.Contains(PlaceholderChUnit, StringComparison.OrdinalIgnoreCase) ||
                    rhs.Contains(VarRate, StringComparison.OrdinalIgnoreCase))
                {
                    return HasChannels(rhs);
                }

                var candidateTokens = GetCandidateTokens(canonical);
                var terms = SplitAdditiveTerms(rhs);
                var foundToken = false;
                foreach (var term in terms)
                {
                    if (TermContainsAnyToken(term, candidateTokens))
                    {
                        foundToken = true;
                        if (HasChannels(term))
                        {
                            return true;
                        }
                    }
                }

                if (foundToken)
                {
                    return false;
                }
            }

            return false;
        }

        /// <summary>
        /// Determines whether a specific fee code is multiplied by copies/pages (COPY / PAGES)
        /// in the given formula (e.g. SC in FC + (SC)(COPY) + DST).
        /// </summary>
        public static bool FeeUsesPages(string? formula, string? feeCode, string? feeName = null)
        {
            var canonical = Codes.NormalizeCanonicalCode(feeCode, feeName);
            if (canonical == Codes.Dst || canonical == Codes.Surcharge || canonical == Codes.SurchargeSuf || canonical == Codes.FirstCopy)
            {
                return false;
            }

            if (!string.IsNullOrWhiteSpace(formula))
            {
                var rhs = formula.Contains('=') ? formula.Split('=', 2)[1] : formula;
                var candidateTokens = GetCandidateTokens(canonical);
                var terms = SplitAdditiveTerms(rhs);
                var foundToken = false;
                foreach (var term in terms)
                {
                    if (TermContainsAnyToken(term, candidateTokens))
                    {
                        foundToken = true;
                        if (HasPages(term))
                        {
                            return true;
                        }
                    }
                }

                if (foundToken)
                {
                    return false;
                }
            }

            return canonical == Codes.SucceedingCopies;
        }

        /// <summary>
        /// Determines whether a fee code is eligible for NTC late-renewal surcharge (SUR / SUR_RSL).
        /// Per NTC CCT 3rd Edition, surcharge applies ONLY to renewable License (LF), Permit (PF),
        /// Radio Operator Certificate (ROC), Accreditation (ACCRED), or VAS Annual Registration (ARF1/ARF2) fees—
        /// NEVER to Filing Fee (FF), Application Fee (AF), Inspection Fee (IF), Seminar Fee (SEM), DST, or Modification.
        /// Note: SUF has its own separate statutory surcharge (SUR_SUF = 25% + 1%/month).
        /// </summary>
        public static bool IsSurchargeableFee(string? feeCode, string? feeName = null)
        {
            var canonical = Codes.NormalizeCanonicalCode(feeCode, feeName);
            return canonical == Codes.Roc ||
                   canonical == Codes.LicenseFee ||
                   canonical == Codes.PermitFee ||
                   canonical == Codes.Accreditation ||
                   canonical == Codes.AnnualRegistration1 ||
                   canonical == Codes.AnnualRegistration2;
        }

        private static string[] GetCandidateTokens(string canonical) => canonical switch
        {
            Codes.LicenseFee => new[] { "LF", "LIC", "RSL" },
            Codes.PermitFee => new[] { "PF", "PERMIT" },
            Codes.Possess => new[] { "POS", "POSS_PERMIT" },
            Codes.Exam => new[] { "EXAM", "EXAMFEE", "EXF" },
            _ => new[] { canonical }
        };

        /// <summary>
        /// Splits a formula RHS on top-level '+' operators (respecting parentheses so expressions like
        /// (ARF1 + (ARF2)(NAS))(YR) remain a single grouped term).
        /// </summary>
        public static List<string> SplitAdditiveTerms(string rhs)
        {
            var result = new List<string>();
            if (string.IsNullOrWhiteSpace(rhs)) return result;

            int depth = 0;
            int start = 0;
            for (int i = 0; i < rhs.Length; i++)
            {
                char c = rhs[i];
                if (c == '(') depth++;
                else if (c == ')') depth = Math.Max(0, depth - 1);
                else if (c == '+' && depth == 0)
                {
                    var segment = rhs.Substring(start, i - start).Trim();
                    if (!string.IsNullOrEmpty(segment)) result.Add(segment);
                    start = i + 1;
                }
            }

            var tail = rhs.Substring(start).Trim();
            if (!string.IsNullOrEmpty(tail)) result.Add(tail);
            return result;
        }

        private static bool TermContainsAnyToken(string term, string[] candidateTokens)
        {
            foreach (var token in candidateTokens)
            {
                if (string.IsNullOrWhiteSpace(token)) continue;
                int idx = 0;
                while ((idx = term.IndexOf(token, idx, StringComparison.OrdinalIgnoreCase)) >= 0)
                {
                    var beforeOk = idx == 0 || !char.IsLetterOrDigit(term[idx - 1]) && term[idx - 1] != '_';
                    var afterIdx = idx + token.Length;
                    var afterOk = afterIdx >= term.Length || !char.IsLetterOrDigit(term[afterIdx]) && term[afterIdx] != '_';
                    if (beforeOk && afterOk)
                    {
                        return true;
                    }
                    idx += token.Length;
                }
            }

            return false;
        }
    }

    public static class Amounts
    {
        // Common Taxes & Base Fees
        public const decimal DocumentaryStampTax = 30.00m;
        public const decimal CertificateModification = 120.00m;
        public const decimal ForeignPilotTemporary = 100.00m;
        public const decimal DefaultFallbackRate = 100.00m;

        // Commercial ROC Rates per Element (Annual)
        public const decimal Roc1RtgAnnualRate = 180.00m;
        public const decimal Roc2RtgAnnualRate = 120.00m;
        public const decimal Roc3RtgAnnualRate = 60.00m;
        public const decimal Roc1PhnAnnualRate = 120.00m;
        public const decimal Roc2PhnAnnualRate = 100.00m;
        public const decimal Roc3PhnAnnualRate = 60.00m;
        public const decimal RocDefaultAnnualRate = 180.00m;

        // Government & Land Mobile Station ROC Rates (NTC CCT 3rd Ed. pp. 13-14)
        public const decimal GovFilingFee = 10.00m;
        public const decimal GovApplicationFee = 20.00m;
        public const decimal GovRocAnnualRate = 60.00m;
        public const decimal LandMobileRocAnnualRate = 60.00m;

        // Special ROC & Aircraft Rates
        public const decimal SpecialRocSeminarFee = 20.00m;
        public const decimal SpecialRocAnnualRate = 60.00m;
        public const decimal AircraftRocAnnualRate = 100.00m;

        // Amateur ROC Rates (NTC CCT 3rd Ed. p. 26)
        public const decimal AmateurRocAnnualRate = 60.00m;
        public const decimal AmateurModificationFee = 50.00m;
        public const decimal AmateurLifetimeFilingFee = 60.00m;
        public const decimal AmateurLifetimeModificationFee = 50.00m;
        public const decimal AmateurLifetimePossessPermitFee = 50.00m;

        // RFID / SRD / WDN Rates
        public const decimal RfidApplicationFee = 180.00m;
        public const decimal RfidHighPowerUnitRate = 300.00m;
        public const decimal RfidLowPowerUnitRate = 100.00m;
        public const decimal SrdWdnUnitRate = 50.00m;

        // TVRO & VAS Provider Rates
        public const decimal TvroRegistrationRate = 6500.00m;
        public const decimal VasFilingFee = 300.00m;
        public const decimal VasAnnualBaseRate = 6000.00m;
        public const decimal VasAnnualExcessRate = 1000.00m;

        // Copies & Certified True Copies
        public const decimal CertifiedTrueCopyFirstPage = 6.00m;
        public const decimal CertifiedTrueCopySucceedingPage = 2.50m;
        public const decimal DuplicateCopyRate = 120.00m;

        // Permits: Amateur Service Rates
        public const decimal AmateurPermitUnitRate = 50.00m;
        public const decimal AmateurForeignVisitorFilingFee = 60.00m;
        public const decimal AmateurForeignVisitorRocRate = 60.00m;
        public const decimal AmateurForeignVisitorClassALicense = 120.00m;
        public const decimal AmateurForeignVisitorClassBLicense = 132.00m;
        public const decimal AmateurForeignVisitorClassCLicense = 144.00m;
        public const decimal AmateurVanityCallSignRate = 1000.00m;
        public const decimal AmateurSpecialEventCallSignRate = 120.00m;

        // Permits: Power-Rated Station Rates
        public const decimal PowerStationFilingFee = 180.00m;
        public const decimal PowerHighPurchaseRate = 240.00m;
        public const decimal PowerHighPossessRate = 120.00m;
        public const decimal PowerHighSellTransferRate = 240.00m;
        public const decimal PowerMediumPurchaseRate = 120.00m;
        public const decimal PowerMediumPossessRate = 96.00m;
        public const decimal PowerMediumSellTransferRate = 120.00m;
        public const decimal PowerLowPurchaseRate = 96.00m;
        public const decimal PowerLowPossessRate = 60.00m;
        public const decimal PowerLowSellTransferRate = 96.00m;

        // Permits: Operational & Equipment Rates
        public const decimal PermitDemoFee = 85.00m;
        public const decimal PermitToTransportRate = 85.00m;
        public const decimal PermitModificationFee = 120.00m;

        // Radio Communications Equipment Dealer/Manufacturer/Service Center
        public const decimal RadioEquipmentFilingFee = 180.00m;
        public const decimal RadioEquipmentDealerPermitRate = 1200.00m;
        public const decimal RadioEquipmentDealerInspectionRate = 720.00m;
        public const decimal RadioEquipmentManufacturerPermitRate = 1760.00m;
        public const decimal RadioEquipmentManufacturerInspectionRate = 720.00m;
        public const decimal RadioEquipmentServiceCenterPermitRate = 720.00m;
        public const decimal RadioEquipmentServiceCenterInspectionRate = 720.00m;

        // Mobile Phone Permits
        public const decimal MobilePhoneFilingFee = 500.00m;
        public const decimal MobilePhoneDealerMainPermitRate = 2500.00m;
        public const decimal MobilePhoneDealerBranchPermitRate = 1500.00m;
        public const decimal MobilePhoneDealerInspectionRate = 1500.00m;
        public const decimal MobilePhoneRetailerPermitRate = 1500.00m;
        public const decimal MobilePhoneRetailerInspectionRate = 1500.00m;
        public const decimal MobilePhoneServiceCenterFilingFee = 180.00m;
        public const decimal MobilePhoneServiceCenterPermitRate = 1200.00m;
        public const decimal MobilePhoneServiceCenterInspectionRate = 720.00m;

        // Permit Copies
        public const decimal PermitCertifiedTrueCopyFirstPage = 24.00m;
        public const decimal PermitCertifiedTrueCopySucceedingPage = 6.00m;

        // Licenses: Amateur Service Rates
        public const decimal AmateurLicenseFilingFee = 60.00m;
        public const decimal AmateurLicenseClassARate = 120.00m;
        public const decimal AmateurLicenseClassBRate = 132.00m;
        public const decimal AmateurLicenseClassCRate = 144.00m;
        public const decimal AmateurLicenseClassDRate = 144.00m;
        public const decimal AmateurLicenseModificationFee = 50.00m;
        public const decimal AmateurLifetimeLicenseFee = 50.00m;
        public const decimal AmateurClubFilingFee = 180.00m;
        public const decimal AmateurClubConstructionPermitFee = 600.00m;
        public const decimal AmateurClubSimplexLicenseFee = 700.00m;
        public const decimal AmateurClubDuplexLicenseFee = 1320.00m;
        public const decimal AmateurClubModificationFee = 50.00m;
        public const decimal AmateurClubModificationCpf = 60.00m;

        // Licenses: Aeronautical Service Rates (NTC CCT 3rd Ed. p. 32)
        public const decimal AeroInspectionFee = 720.00m;
        public const decimal AeroFilingFee = 180.00m;
        public const decimal AeroModificationFee = 180.00m;
        public const decimal AeroFixedHighCpf = 1080.00m;
        public const decimal AeroFixedHighLf = 1080.00m;
        public const decimal AeroFixedHighModCpf = 1080.00m;
        public const decimal AeroFixedMedCpf = 840.00m;
        public const decimal AeroFixedMedLf = 960.00m;
        public const decimal AeroFixedMedModCpf = 840.00m;
        public const decimal AeroFixedLowCpf = 600.00m;
        public const decimal AeroFixedLowLf = 840.00m;
        public const decimal AeroFixedLowModCpf = 600.00m;
        public const decimal AeroAircraftHighCpf = 960.00m;
        public const decimal AeroAircraftHighLf = 1320.00m;
        public const decimal AeroAircraftMedCpf = 840.00m;
        public const decimal AeroAircraftMedLf = 1080.00m;
        public const decimal AeroAircraftLowCpf = 720.00m;
        public const decimal AeroAircraftLowLf = 840.00m;

        // Licenses: Maritime Service Rates
        public const decimal MaritimeFilingFee = 180.00m;
        public const decimal MaritimeModificationFee = 180.00m;
        public const decimal MaritimeInspectionFee = 720.00m;
        public const decimal MaritimeDomHighCpf = 720.00m;
        public const decimal MaritimeDomHighLf = 840.00m;
        public const decimal MaritimeDomMedCpf = 600.00m;
        public const decimal MaritimeDomMedLf = 720.00m;
        public const decimal MaritimeDomLowCpf = 480.00m;
        public const decimal MaritimeDomLowLf = 600.00m;
        public const decimal MaritimeIntlLf = 180.00m;
        public const decimal MaritimeIntlIf = 1200.00m;
        public const decimal MaritimeIntlModCpf = 1200.00m;
        public const decimal MarPrivCoastHighCpf = 1320.00m;
        public const decimal MarPrivCoastHighLf = 1440.00m;
        public const decimal MarPrivCoastMedCpf = 960.00m;
        public const decimal MarPrivCoastMedLf = 1200.00m;
        public const decimal MarPrivCoastLowCpf = 600.00m;
        public const decimal MarPrivCoastLowLf = 1080.00m;
        public const decimal MarPrivCoastHfCpf = 480.00m;
        public const decimal MarPrivCoastHfLf = 720.00m;
        public const decimal MarPrivCoastHfIf = 720.00m;
        public const decimal MarPrivCoastVhfCpf = 480.00m;
        public const decimal MarPrivCoastVhfLf = 480.00m;
        public const decimal MarPrivCoastVhfIf = 480.00m;
        public const decimal MarPubCoastHighCpf = 1200.00m;
        public const decimal MarPubCoastHighLf = 2160.00m;
        public const decimal MarPubCoastMedCpf = 840.00m;
        public const decimal MarPubCoastMedLf = 1680.00m;
        public const decimal MarPubCoastLowCpf = 480.00m;
        public const decimal MarPubCoastLowLf = 1200.00m;
        public const decimal MarPubCoastIf = 840.00m;
        public const decimal MarPubCoastHfHighLf = 1560.00m;
        public const decimal MarPubCoastHfMedLf = 1080.00m;
        public const decimal MarPubCoastHfLowLf = 480.00m;
        public const decimal MarPubCoastHfCpf = 480.00m;
        public const decimal MarPubCoastHfIf = 720.00m;
        public const decimal MarPubCoastVhfCpf = 480.00m;
        public const decimal MarPubCoastVhfLf = 1200.00m;
        public const decimal MarPubCoastVhfIf = 480.00m;

        // Licenses: Fixed & Land Mobile (FLM) Rates
        public const decimal FlmFilingFee = 180.00m;
        public const decimal FlmModificationFee = 180.00m;
        public const decimal FlmCpfStandard = 240.00m;
        public const decimal FlmCpfRepeater = 600.00m;

        // Licenses: Other Services Rates
        public const decimal OtherMicrowaveLf = 480.00m;
        public const decimal OtherMicrowaveIf = 480.00m;
        public const decimal OtherVsatLf = 360.00m;
        public const decimal OtherVsatIf = 420.00m;
        public const decimal OtherTrunkedLf = 1680.00m;
        public const decimal OtherTrunkedIf = 360.00m;
        public const decimal OtherBwaLf = 480.00m;
        public const decimal OtherBwaIf = 480.00m;
        public const decimal OtherWdnLf = 480.00m;
        public const decimal OtherWdnIf = 480.00m;
        public const decimal OtherWdnCpf = 360.00m;
        public const decimal OtherBtsLf = 480.00m;
        public const decimal OtherBtsIf = 480.00m;
        public const decimal OtherBtsCpf = 360.00m;
        public const decimal OtherDefaultModCpf = 360.00m;

        // Licenses: TVRO & CATV Rates
        public const decimal TvroLicenseFee = 2600.00m;
        public const decimal TvroModificationFee = 180.00m;
        public const decimal CatvFilingFee = 400.00m;
        public const decimal CatvConstructionPermitFee = 1140.00m;
        public const decimal CatvLicenseFee = 3600.00m;
        public const decimal CatvInspectionFee = 720.00m;
        public const decimal CatvModificationFee = 180.00m;

        // Other Categories (Licenses, Permits, Exams, Accreditations, Requests)
        public const decimal LicenseFilingFee = 180.00m;
        public const decimal DefaultLicenseRate = 500.00m;
        public const decimal PermitFilingFee = 100.00m;
        public const decimal DefaultPermitRate = 300.00m;
        public const decimal ExamApplicationFee = 50.00m;
        public const decimal DefaultExamRate = 50.00m;
        public const decimal AccreditationFilingFee = 300.00m;
        public const decimal DefaultAccreditationRate = 1200.00m;
        public const decimal DefaultRequestRate = 150.00m;

        // CPE Supplier Accreditation Rates (NTC CCT 3rd Ed. p. 90)
        public const decimal CpeFilingFee = 500.00m;
        public const decimal CpeMobileFilingFee = 500.00m;
        public const decimal CpeNonMobileFilingFee = 180.00m;
        public const decimal CpeMobilePermitRate = 2500.00m;
        public const decimal CpeMobileInspectionRate = 1500.00m;
        public const decimal CpeNonMobilePermitRate = 1200.00m;
        public const decimal CpeNonMobileInspectionRate = 720.00m;
        public const decimal CpeModificationFee = 120.00m;

        // 3rd Edition Regional Office Additional Statutory Rates (NTC CCT 3rd Ed. pp. 40, 104, 107)
        public const decimal DeletionCertificateFee = 200.00m;
        public const decimal PermitToImportFee = 240.00m;
        public const decimal CertificateOfExemptionFee = 120.00m;
        public const decimal StatusCertificationFee = 120.00m;
    }

    public static class Surcharges
    {
        public const int Tier1Days = 180;
        public const int Tier2Days = 365;
        public const double ExcessBlockDays = 180.0;
        public const decimal Tier1Multiplier = 0.50m;
        public const decimal Tier2Multiplier = 1.00m;
        public const decimal ExcessStepMultiplier = 0.50m;

        // Spectrum User Fee (SUF) Surcharge: 25% base + 1% per month of delay (NTC CCT 3rd Ed. pp. 51, 58, 68)
        public const decimal SufBasePenaltyMultiplier = 0.25m;
        public const decimal SufMonthlyPenaltyMultiplier = 0.01m;
    }

    public static class Formulas
    {
        // Certificates Formulas (NTC CCT 3rd Ed. pp. 12-14, 24-26, 93, 96, 107)
        public const string RocNew = "FEEROC = (ROC)(YR) + DST";
        public const string RocRenewal = "FEEROC = (ROC)(YR) + DST + SUR";
        public const string RocModification = "FEEROC = MOD + DST";
        public const string GovRocNew = "FEEROC = FF + AF + (ROC)(YR) + DST";
        public const string GovRocRenewal = "FEEROC = (ROC)(YR) + DST + SUR";
        public const string LandMobileRocNew = "FEEROC = FF + AF + (ROC)(YR) + DST";
        public const string LandMobileRocRenewal = "FEEROC = (ROC)(YR) + DST + SUR";
        public const string SpecialRocNew = "FEEROC = AF + SEM + (ROC)(YR) + DST";
        public const string SpecialRocRenewal = "FEEROC = (ROC)(YR) + DST + SUR";
        public const string AmateurRocNew = "FEEAT-ROC = (ROC)(YR) + DST";
        public const string AmateurRocRenewal = "FEEAT-ROC = (ROC)(YR) + DST + SUR";
        public const string AmateurLifetimeNew = "FEEAT-LIFETIME = LF + DST";
        public const string AmateurLifetime = "FEEAT-LIFETIME = FF + MOD + DST";
        public const string AmateurModification = "FEEAT-ROC = MOD + DST";
        public const string DeletionCertificate = "FEECERT = FF + CERT + DST";
        public const string PermitToImport = "FEEIMPORT = IMP + DST";
        public const string CertificateOfExemption = "FEECERT = EXEMPT + DST";
        public const string StatusCertification = "FEE = STATUS + DST";
        public const string FlmPurchaseExtension = "FEEPUR = (FF)(UNIT) + (PUR)(UNIT) + (SUF)(CH_UNIT) + DST + SUR_SUF";
        public const string FlmConstructionNew = "FEECPF = (CPF)(UNIT) + DST";
        public const string FlmConstructionModification = "FEECPF = (MOD)(UNIT) + DST";
        public const string RfidRegistration = "FEEREG = AF + (REG)(UNIT) + DST";
        public const string TvroRegistration = "FEETVROREG = REG + DST";
        public const string VasRenewal = "FEECERT = FF + (ARF1 + (ARF2)(NAS))(YR) + DST";
        public const string VasRenewalWithSurcharge = "FEECERT = FF + (ARF1 + (ARF2)(NAS))(YR) + DST + SUR";
        public const string CertifiedTrueCopy = "FEECTC = FC + (SC)(COPY) + DST";
        public const string DuplicateCopy = "FEEDUP = DUP + DST";

        // Permits Formulas
        public const string PermitAmateurPurchase = "TOTAL = (PUR)(UNIT) + DST";
        public const string PermitAmateurPossess = "TOTAL = (POS)(UNIT) + DST";
        public const string PermitAmateurPurchasePossess = "FEEPUR/POS = (PUR)(UNIT) + (POS)(UNIT) + DST";
        public const string PermitAmateurSellTransfer = "FEESTF = (STF)(UNIT) + DST";
        public const string PermitAmateurForeignVisitor = "FEEAT-TEMPORARY = FF + (PUR)(UNIT) + (POS)(UNIT) + (ROC)(YR) + (LF)(YR) + DST";
        public const string PermitAmateurVanity = "FEEVANITY-AT = (SP)(YR) + DST";
        public const string PermitAmateurSpecialEvent = "FEESPECIAL EVENT-AT = SP + DST";
        public const string PermitStationPurchase = "TOTAL = (PUR)(UNIT) + DST";
        public const string PermitStationPossess = "TOTAL = (POS)(UNIT) + DST";
        public const string PermitStationPurchasePossess = "FEEPUR/POS = (FF)(UNIT) + (PUR)(UNIT) + (POS)(UNIT) + DST";
        public const string PermitStationSellTransfer = "FEESTF = (STF)(UNIT) + DST";
        public const string PermitDemoPropagate = "FEEDEMO = (FF)(UNIT) + (DEMO)(CH_UNIT) + DST";
        public const string PermitTransport = "FEEPTR = (PTR)(UNIT) + DST";
        public const string PermitDealerNew = "FEEDP = FF + (PF)(YR) + (IF)(YR) + DST";
        public const string PermitDealerRenewal = "FEEDP = (PF)(YR) + (IF)(YR) + DST + SUR";
        public const string PermitDealerModification = "FEEDP = MOD + DST";
        public const string PermitMobilePhoneDealerNew = "FEEMPDP = FF + (PF)(YR) + (IF)(YR) + DST";
        public const string PermitMobilePhoneDealerRenewal = "FEEMPDP = (PF)(YR) + (IF)(YR) + DST + SUR";
        public const string PermitMobilePhoneDealerModification = "FEEMPDP = MOD + DST";
        public const string PermitMobilePhoneRetailerNew = "FEEMPRRP = FF + (PF)(YR) + (IF)(YR) + DST";
        public const string PermitMobilePhoneRetailerRenewal = "FEEMPRRP = (PF)(YR) + (IF)(YR) + DST + SUR";
        public const string PermitMobilePhoneRetailerModification = "FEEMPRRP = MOD + DST";
        public const string PermitMobilePhoneServiceCenterNew = "FEEMPSCP = FF + (PF)(YR) + (IF)(YR) + DST";
        public const string PermitMobilePhoneServiceCenterRenewal = "FEEMPSCP = (PF)(YR) + (IF)(YR) + DST + SUR";
        public const string PermitMobilePhoneServiceCenterModification = "FEEMPSCP = MOD + DST";
        public const string PermitCertifiedTrueCopy = "TOTAL = FC + (SC)(COPY) + DST";
        public const string PermitDuplicateCopy = "TOTAL = DUP + DST";

        // Licenses Formulas
        public const string LicenseAmateurNew = "FEEAT-RSL = FF + (LF)(YR) + DST";
        public const string LicenseAmateurRenewal = "FEEAT-RSL = (LF)(YR) + DST + SUR";
        public const string LicenseAmateurModification = "FEEAT-RSL = FF + MOD + DST";
        public const string LicenseAmateurLifetimeNew = "FEEAT-LIFETIME = LF + DST";
        public const string LicenseAmateurLifetimeModification = "FEEAT-LIFETIME = FF + MOD + DST";
        public const string LicenseAmateurClubNew = "FEEAT-RSL-CLUB = FF + CPF + (LF)(YR) + DST";
        public const string LicenseAmateurClubRenewal = "FEEAT-RSL-CLUB = (LF)(YR) + DST + SUR";
        public const string LicenseAmateurClubModification = "FEEAT-RSL-CLUB = FF + CPF + MOD + DST";

        public const string LicenseAeroFixedNew = "FEERSL = CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseAeroFixedRenewal = "FEERSL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseAeroFixedModification = "FEERSL = FF + CPF + MOD + DST";
        public const string LicenseAeroAircraftNew = "FEEASL = CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseAeroAircraftRenewal = "FEEASL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseAeroAircraftModification = "FEEASL = FF + CPF + MOD + DST";

        public const string LicenseMaritimeDomesticWithoutEquipNew = "FEESSL = CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseMaritimeDomesticWithEquipNew = "FEESSL = (FF)(UNIT) + (PUR)(UNIT) + (POS)(UNIT) + CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseMaritimeDomesticRenewal = "FEESSL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseMaritimeDomesticModification = "FEESSL = FF + CPF + MOD + DST";
        public const string LicenseMaritimeIntlRenewal = "FEESSL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseMaritimeIntlModification = "FEESSL = (FF)(UNIT) + (PUR)(UNIT) + (POS)(UNIT) + CPF + MOD + DST";
        public const string LicenseMaritimePrivateCoastalNew = "FEEPRI-COASTAL = CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseMaritimePrivateCoastalRenewal = "FEEPRI-COASTAL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseMaritimePrivateCoastalModification = "FEEPRI-COASTAL = FF + CPF + MOD + DST";
        public const string LicenseMaritimePublicCoastalNew = "FEEPUB-COASTAL = CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseMaritimePublicCoastalRenewal = "FEEPUB-COASTAL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseMaritimePublicCoastalModification = "FEEPUB-COASTAL = FF + CPF + MOD + DST";

        public const string LicenseFlmNew = "FEERSL = (CPF)(UNIT) + (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + (SUF)(CH_UNIT)(YR) + DST";
        public const string LicenseFlmRenewal = "FEERSL = (LF)(CH_UNIT)(YR) + (IF)(UNIT)(YR) + (SUF)(CH_UNIT)(YR) + DST + SUR";
        public const string LicenseFlmModification = "FEERSL = (FF)(UNIT) + (CPF)(UNIT) + (MOD)(UNIT) + DST";
        public const string LicenseFlmPortableModification = "FEERSL = MOD + DST";

        public const string LicenseOtherNew = "FEERSL = (CPF)(CH_UNIT) + (LF)(CH_UNIT)(YR) + (IF)(CH_UNIT)(YR) + (SUF)(YR) + DST";
        public const string LicenseOtherRenewal = "FEERSL = (LF)(CH_UNIT)(YR) + (IF)(CH_UNIT)(YR) + (SUF)(YR) + DST + SUR";
        public const string LicenseOtherModification = "FEERSL = FF + (CPF)(CH_UNIT) + MOD + DST";
        public const string LicenseOtherModificationAdminOnly = "FEERSL = FF + MOD + DST";
        public const string LicenseOtherBtsModification = "FEERSL = FF + (CPF)(CH_UNIT) + MOD + DST";

        public const string LicenseTvroNew = "FEETVRORSL = (LF)(YR) + DST";
        public const string LicenseTvroRenewal = "FEETVRORSL = (LF)(YR) + DST + SUR";
        public const string LicenseTvroModification = "FEEMOD = MOD + DST";
        public const string LicenseCatvNew = "FEECATVRSL = FF + CPF + (LF)(YR) + (IF)(YR) + DST";
        public const string LicenseCatvRenewal = "FEECATVRSL = (LF)(YR) + (IF)(YR) + DST + SUR";
        public const string LicenseCatvModification = "FEEMOD = MOD + DST";

        public const string LicenseCertifiedTrueCopy = "TOTAL = FC + (SC)(COPY) + DST";
        public const string LicenseDuplicateCopy = "TOTAL = DUP + DST";

        // General / Fallback Formulas
        public const string LicenseNew = "FEELIC = FF + (LIC)(YR)(UNIT) + DST";
        public const string LicenseRenewal = "FEELIC = FF + (LIC)(YR)(UNIT) + DST + SUR";
        public const string LicenseModification = "FEELIC = FF + MOD + DST";
        public const string PermitStandard = "FEEPERMIT = FF + (PERMIT)(UNIT) + DST";
        public const string ExamStandard = "FEEEXAM = EXAMFEE";
        public const string AccreditationNew = "FEEACCRED = FF + (ACCRED)(YR) + DST";
        public const string AccreditationRenewal = "FEEACCRED = FF + (ACCRED)(YR) + DST + SUR";
        public const string AccreditationModification = "FEEACCRED = FF + MOD + DST";
        public const string CpeAccreditationNew = "FEECPE = FF + (PF)(YR) + (IF)(YR) + DST";
        public const string CpeAccreditationRenewal = "FEECPE = (PF)(YR) + (IF)(YR) + DST + SUR";
        public const string CpeAccreditationModification = "FEECPE = MOD + DST";
        public const string RequestStandard = "FEEREQ = REQ_FEE + DST";
        public const string RequestsAndComplaintsFree = "TOTAL = 0";
        public const string DefaultStandard = "FEE = (RATE)(YR)(UNIT) + DST";
        public const string DefaultRenewal = "FEE = (RATE)(YR)(UNIT) + DST + SUR";
    }
}
