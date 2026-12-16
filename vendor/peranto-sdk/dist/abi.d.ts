export declare const didRegistryAbi: readonly [{
    readonly type: "function";
    readonly name: "identityOwner";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "deactivated";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "changed";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "DELEGATE_SVC";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly type: "function";
    readonly name: "DELEGATE_SIG_AUTH";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly type: "function";
    readonly name: "DELEGATE_VERI_KEY";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly type: "function";
    readonly name: "isServiceAttributeName";
    readonly stateMutability: "pure";
    readonly inputs: readonly [{
        readonly name: "name";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "setAttribute";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "name";
        readonly type: "bytes32";
    }, {
        readonly name: "value";
        readonly type: "bytes";
    }, {
        readonly name: "validity";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "getAttribute";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "name";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "value";
        readonly type: "bytes";
    }, {
        readonly name: "validTo";
        readonly type: "uint256";
    }, {
        readonly name: "active";
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "attributeCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "attributeNameAt";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "index";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly type: "function";
    readonly name: "activeAttributeCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "changeOwner";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "newOwner";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "addDelegate";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "delegateType";
        readonly type: "bytes32";
    }, {
        readonly name: "delegate";
        readonly type: "address";
    }, {
        readonly name: "validity";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "revokeDelegate";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "delegateType";
        readonly type: "bytes32";
    }, {
        readonly name: "delegate";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "validDelegate";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "delegateType";
        readonly type: "bytes32";
    }, {
        readonly name: "delegate";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "delegates";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "delegateType";
        readonly type: "bytes32";
    }, {
        readonly name: "delegate";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "delegateCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "delegateAt";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }, {
        readonly name: "index";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly name: "delegateType";
        readonly type: "bytes32";
    }, {
        readonly name: "delegate";
        readonly type: "address";
    }, {
        readonly name: "validTo";
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "deactivate";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "event";
    readonly name: "DIDOwnerChanged";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "owner";
        readonly type: "address";
        readonly indexed: false;
    }, {
        readonly name: "previousChange";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "DIDDelegateChanged";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "delegateType";
        readonly type: "bytes32";
        readonly indexed: false;
    }, {
        readonly name: "delegate";
        readonly type: "address";
        readonly indexed: false;
    }, {
        readonly name: "validTo";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "previousChange";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "DIDAttributeChanged";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "name";
        readonly type: "bytes32";
        readonly indexed: false;
    }, {
        readonly name: "value";
        readonly type: "bytes";
        readonly indexed: false;
    }, {
        readonly name: "validTo";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "previousChange";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "DIDDeactivated";
    readonly inputs: readonly [{
        readonly name: "identity";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "previousChange";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}];
export declare const schemaRegistryAbi: readonly [{
    readonly type: "function";
    readonly name: "registerSchema";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "schemaHash";
        readonly type: "bytes32";
    }, {
        readonly name: "uri";
        readonly type: "string";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "getSchema";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "schemaHash";
        readonly type: "bytes32";
    }, {
        readonly name: "uri";
        readonly type: "string";
    }, {
        readonly name: "publisher";
        readonly type: "address";
    }, {
        readonly name: "registeredAt";
        readonly type: "uint64";
    }, {
        readonly name: "exists";
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "schemaExists";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "governance";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "publishers";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "publisher";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "setGovernance";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "next";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setPublisher";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "publisher";
        readonly type: "address";
    }, {
        readonly name: "allowed";
        readonly type: "bool";
    }];
    readonly outputs: readonly [];
}];
export declare const attesterRegistryAbi: readonly [{
    readonly type: "function";
    readonly name: "addSchema";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "authorizeAttester";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "revokeAttester";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "isAuthorized";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "authorized";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "minStake";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "stakeOf";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "unbondDelay";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "unbondReleaseAt";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "governance";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "schemaRegistry";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "tokenRegistry";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "setTokenRegistry";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "next";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setGovernance";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "next";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setUnbondDelay";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "next";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "slash";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "to";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "stakeAndJoin";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "startUnbond";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "withdraw";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}];
export declare const credentialStatusAbi: readonly [{
    readonly type: "event";
    readonly name: "CredentialAnchored";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "attester";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "subject";
        readonly type: "address";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "CredentialAnchoredV2";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "attester";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "subject";
        readonly type: "address";
        readonly indexed: false;
    }, {
        readonly name: "validUntil";
        readonly type: "uint64";
        readonly indexed: false;
    }, {
        readonly name: "claimsCommitment";
        readonly type: "bytes32";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "CredentialRevoked";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "attester";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "reason";
        readonly type: "string";
        readonly indexed: false;
    }];
}, {
    readonly type: "function";
    readonly name: "anchor";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "subject";
        readonly type: "address";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "anchorV2";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "subject";
        readonly type: "address";
    }, {
        readonly name: "validUntil";
        readonly type: "uint64";
    }, {
        readonly name: "claimsCommitment";
        readonly type: "bytes32";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "anchorFee";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "isValid";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "revoke";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }, {
        readonly name: "reason";
        readonly type: "string";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "status";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "st";
        readonly type: "uint8";
    }, {
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "subject";
        readonly type: "address";
    }, {
        readonly name: "anchoredAt";
        readonly type: "uint64";
    }, {
        readonly name: "revokeReason";
        readonly type: "string";
    }];
}, {
    readonly type: "function";
    readonly name: "statusV2";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "st";
        readonly type: "uint8";
    }, {
        readonly name: "attester";
        readonly type: "address";
    }, {
        readonly name: "schemaId";
        readonly type: "bytes32";
    }, {
        readonly name: "subject";
        readonly type: "address";
    }, {
        readonly name: "anchoredAt";
        readonly type: "uint64";
    }, {
        readonly name: "validUntil";
        readonly type: "uint64";
    }, {
        readonly name: "claimsCommitment";
        readonly type: "bytes32";
    }, {
        readonly name: "revokeReason";
        readonly type: "string";
    }];
}];
export declare const nameRegistryAbi: readonly [{
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "labelHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "label";
        readonly type: "string";
        readonly indexed: false;
    }, {
        readonly name: "owner";
        readonly type: "address";
        readonly indexed: true;
    }];
    readonly name: "NameRegistered";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "labelHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "previousOwner";
        readonly type: "address";
        readonly indexed: true;
    }];
    readonly name: "NameReleased";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "labelHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "from";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "to";
        readonly type: "address";
        readonly indexed: true;
    }];
    readonly name: "NameTransferred";
    readonly type: "event";
}, {
    readonly type: "function";
    readonly name: "primaryLabelOf";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly type: "function";
    readonly name: "register";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "label";
        readonly type: "string";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "registrationFee";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "release";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "label";
        readonly type: "string";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "resolve";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "label";
        readonly type: "string";
    }];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "setPrimary";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "label";
        readonly type: "string";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "transfer";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "label";
        readonly type: "string";
    }, {
        readonly name: "to";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}];
export declare const protocolTreasuryAbi: readonly [{
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "from";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "Deposited";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "periodId";
        readonly type: "uint256";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "total";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "nodeCount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "Distributed";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "node";
        readonly type: "address";
        readonly indexed: true;
    }];
    readonly name: "NodeRemoved";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "allowed";
        readonly type: "bool";
        readonly indexed: false;
    }];
    readonly name: "TokenAllowed";
    readonly type: "event";
}, {
    readonly type: "function";
    readonly name: "allowedToken";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "distribute";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "periodId";
        readonly type: "uint256";
    }, {
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "distributed";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }, {
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "equalBps";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "getAllowedTokens";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "out";
        readonly type: "address[]";
    }];
}, {
    readonly type: "function";
    readonly name: "getNodes";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address[]";
    }];
}, {
    readonly type: "function";
    readonly name: "governance";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "isNode";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "isTokenAllowed";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "nativeAllowed";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "nodeCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "removeNode";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "node";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "selfUnregister";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setTokenAllowed";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "allowed";
        readonly type: "bool";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "weightBps";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}];
export declare const disCOFactoryAbi: readonly [{
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "node";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "creator";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "name";
        readonly type: "string";
        readonly indexed: false;
    }];
    readonly name: "NodeCreated";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "node";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "creator";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "reserveFloor";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "NodeSeeded";
    readonly type: "event";
}, {
    readonly type: "function";
    readonly name: "allNodes";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "createNode";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "name_";
        readonly type: "string";
    }];
    readonly outputs: readonly [{
        readonly name: "node";
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "createNodeWithConfig";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "name_";
        readonly type: "string";
    }, {
        readonly name: "reserveFloor_";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly name: "node";
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "createNodeWithTokenSeed";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "name_";
        readonly type: "string";
    }, {
        readonly name: "reserveFloor_";
        readonly type: "uint256";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly name: "node";
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "defaultReserveFloor";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "nodeByCreator";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "nodeCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "periodBlocks";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}];
export declare const disCONodeAbi: readonly [{
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "from";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "toNode";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "toProtocol";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "ActivityFee";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "actor";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "credHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }];
    readonly name: "AnchorRecorded";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "residualTo";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "nativeAmount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "Dissolved";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "otherNode";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "periodId";
        readonly type: "uint256";
        readonly indexed: true;
    }];
    readonly name: "FederationLinked";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "periodId";
        readonly type: "uint256";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }, {
        readonly name: "sustainBps";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "Harvested";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "account";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "joined";
        readonly type: "bool";
        readonly indexed: false;
    }];
    readonly name: "MemberUpdated";
    readonly type: "event";
}, {
    readonly anonymous: false;
    readonly inputs: readonly [{
        readonly name: "from";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "to";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "token";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
    readonly name: "Tipped";
    readonly type: "event";
}, {
    readonly type: "function";
    readonly name: "addFederationLink";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "otherNode";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "addMember";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "account";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "carePoints";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "contribute";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "createdPeriod";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "currentPeriod";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "dissolve";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "residualTo";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "dissolved";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "governance";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly type: "function";
    readonly name: "harvest";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "periodId";
        readonly type: "uint256";
    }, {
        readonly name: "token";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "isMember";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "livelihoodPoints";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "lovePoints";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "memberCount";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "members";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "address[]";
    }];
}, {
    readonly type: "function";
    readonly name: "name";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "string";
    }];
}, {
    readonly type: "function";
    readonly name: "periodBlocks";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "periodStats";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly name: "love";
        readonly type: "uint256";
    }, {
        readonly name: "care";
        readonly type: "uint256";
    }, {
        readonly name: "anchors";
        readonly type: "uint256";
    }, {
        readonly name: "federationLinks";
        readonly type: "uint256";
    }, {
        readonly name: "harvested";
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "recordAnchor";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "credHash";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "removeMember";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "account";
        readonly type: "address";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "reserveFloor";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "seedToken";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setReserveFloor";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "next";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "setReserveFloor";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "next";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "sustainBpsFor";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "periodId";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "tip";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly name: "to";
        readonly type: "address";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}, {
    readonly type: "function";
    readonly name: "tokenHarvested";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }, {
        readonly name: "";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "withdraw";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "to";
        readonly type: "address";
    }, {
        readonly name: "token";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [];
}];
/** Minimal ERC-20 for approve / balance / metadata */
export declare const erc20PaymentAbi: readonly [{
    readonly type: "function";
    readonly name: "approve";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly name: "spender";
        readonly type: "address";
    }, {
        readonly name: "amount";
        readonly type: "uint256";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly type: "function";
    readonly name: "allowance";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "owner";
        readonly type: "address";
    }, {
        readonly name: "spender";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "balanceOf";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "account";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly type: "function";
    readonly name: "decimals";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "uint8";
    }];
}, {
    readonly type: "function";
    readonly name: "symbol";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly type: "string";
    }];
}];
/** Native payment token sentinel (PAS/ETH). */
export declare const NATIVE_TOKEN: "0x0000000000000000000000000000000000000000";
