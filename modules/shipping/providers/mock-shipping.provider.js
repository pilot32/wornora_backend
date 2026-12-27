const { PAYMENT_METHODS } = require('../../../constants/payment.constants');
const ApiError = require('../../../utils/apiError');

const REMOTE_PINCODE_PREFIXES = ['7', '8', '9'];
const FREE_SHIPPING_THRESHOLD = Number(process.env.FREE_SHIPPING_THRESHOLD || 1999);

const roundCurrency = (value) => Math.round(value * 100) / 100;

const getZone = (pickupPostalCode, deliveryPostalCode) => {
    if (pickupPostalCode.slice(0, 3) === deliveryPostalCode.slice(0, 3)) {
        return 'LOCAL';
    }

    if (REMOTE_PINCODE_PREFIXES.includes(deliveryPostalCode.charAt(0))) {
        return 'REMOTE';
    }

    if (pickupPostalCode.charAt(0) === deliveryPostalCode.charAt(0)) {
        return 'REGIONAL';
    }

    return 'NATIONAL';
};

const STANDARD_BASE_FEES = {
    LOCAL: 45,
    REGIONAL: 65,
    NATIONAL: 85,
    REMOTE: 115
};
const EXTRA_HALF_KG_FEE = 20;

const getWeightSurcharge = (chargeableWeightKg) => {
    const additionalHalfKgSlabs = Math.max(0, Math.ceil((chargeableWeightKg - 0.5) / 0.5));
    return additionalHalfKgSlabs * EXTRA_HALF_KG_FEE;
};

const createMockShippingProvider = () => ({
    name: 'mock',
    policy: {
        freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
        standardBaseFees: STANDARD_BASE_FEES,
        extraHalfKgFee: EXTRA_HALF_KG_FEE,
    },

    async getQuote({ pickupPostalCode, deliveryPostalCode, paymentMethod, declaredValue, shipment }) {
        if (!/^\d{6}$/.test(deliveryPostalCode)) {
            throw new ApiError(400, 'A valid six-digit delivery postal code is required');
        }

        const zone = getZone(pickupPostalCode, deliveryPostalCode);
        const baseCharge = STANDARD_BASE_FEES[zone];
        const weightSurcharge = getWeightSurcharge(shipment.chargeableWeightKg);
        const freeShippingApplied = declaredValue >= FREE_SHIPPING_THRESHOLD;
        const standardShippingFee = freeShippingApplied ? 0 : roundCurrency(baseCharge + weightSurcharge);
        const expressShippingFee = roundCurrency(standardShippingFee + 40);
        const codFee = paymentMethod === PAYMENT_METHODS.COD
            ? Math.max(20, roundCurrency(declaredValue * 0.02))
            : 0;
        const surfaceCharge = roundCurrency(standardShippingFee + codFee);
        const expressCharge = roundCurrency(expressShippingFee + codFee);

        return {
            provider: 'mock',
            isEstimated: true,
            freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
            freeShippingApplied,
            providerQuoteId: `mock-${pickupPostalCode}-${deliveryPostalCode}-${shipment.chargeableWeightKg}`,
            pickupPostalCode,
            deliveryPostalCode,
            zone,
            serviceable: true,
            shipment,
            courierOptions: [
                {
                    courierId: 'mock-surface',
                    courierName: 'Mock Surface',
                    shippingFee: standardShippingFee,
                    codFee,
                    deliveryCharge: surfaceCharge,
                    estimatedDeliveryDays: { min: 4, max: 7 },
                    codAvailable: true,
                    recommended: true
                },
                {
                    courierId: 'mock-express',
                    courierName: 'Mock Express',
                    shippingFee: expressShippingFee,
                    codFee,
                    deliveryCharge: expressCharge,
                    estimatedDeliveryDays: { min: 2, max: 4 },
                    codAvailable: true,
                    recommended: false
                }
            ]
        };
    }
});

module.exports = {
    createMockShippingProvider,
    FREE_SHIPPING_THRESHOLD
};
