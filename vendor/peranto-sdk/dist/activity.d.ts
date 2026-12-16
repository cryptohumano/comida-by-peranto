import type { Address, Hex } from "viem";
/** Canonical activity types for the user transaction table. */
export type ActivityTxType = "name.register" | "name.release" | "vc.anchor" | "vc.revoke" | "did.service" | "did.service.clear" | "disco.create" | "disco.tip" | "disco.contribute" | "disco.member.join" | "disco.member.leave" | "disco.dissolve" | "disco.harvest" | "wallet.send" | "wallet.receive";
export declare const ACTIVITY_TX_LABELS: Record<ActivityTxType, string>;
export type ActivityTx = {
    id: string;
    type: ActivityTxType;
    label: string;
    txHash: Hex;
    blockNumber: bigint;
    logIndex: number;
    /** Counterparty address when relevant (tip to/from, member, etc.). */
    counterpart?: Address;
    /** PAS amount when the event carries value. */
    valueWei?: bigint;
    /** Human detail (label name, node name, reason, short hash). */
    detail?: string;
    node?: Address;
    role?: "from" | "to" | "subject" | "attester" | "owner" | "creator" | "governance";
};
export declare function activityTypeOptions(): Array<{
    value: ActivityTxType;
    label: string;
}>;
