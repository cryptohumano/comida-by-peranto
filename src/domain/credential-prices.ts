/** Credenciales verificables que pueden desbloquear un precio especial por producto. */
export const CREDENTIAL_PRICE_OPTIONS = [
  { id: "peranto:Member:v1", label: "CiGo Member" },
  { id: "peranto:ProofOfResidence:v1", label: "Comprobante de domicilio" },
  { id: "peranto:Elector:v1", label: "Credencial de elector" },
  { id: "peranto:LivenessCheck:v1", label: "Prueba de vida" },
  { id: "peranto:CommonsWork:v1", label: "Trabajo comunitario" },
  { id: "peranto:CareContribution:v1", label: "Cuidados" },
  { id: "peranto:EcoTestResult:v1", label: "Resultado eco" },
  { id: "peranto:TipReceipt:v1", label: "Recibo de propina" },
] as const;

export function credentialPriceLabel(schemaKey: string | null | undefined) {
  return CREDENTIAL_PRICE_OPTIONS.find((option) => option.id === schemaKey)?.label ?? "Credencial";
}
