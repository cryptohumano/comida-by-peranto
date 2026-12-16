"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ACTIVITY_TX_LABELS = void 0;
exports.activityTypeOptions = activityTypeOptions;
exports.ACTIVITY_TX_LABELS = {
    "name.register": "Nombre registrado",
    "name.release": "Nombre liberado",
    "vc.anchor": "Credencial anclada",
    "vc.revoke": "Credencial revocada",
    "did.service": "Servicio DID",
    "did.service.clear": "Servicio DID quitado",
    "disco.create": "Nodo creado",
    "disco.tip": "Tip",
    "disco.contribute": "Contribute",
    "disco.member.join": "Alta de miembro",
    "disco.member.leave": "Baja de miembro",
    "disco.dissolve": "Nodo disuelto",
    "disco.harvest": "Harvest",
    "wallet.send": "Envío PAS",
    "wallet.receive": "Recepción PAS",
};
function activityTypeOptions() {
    return Object.keys(exports.ACTIVITY_TX_LABELS).map((value) => ({
        value,
        label: exports.ACTIVITY_TX_LABELS[value],
    }));
}
