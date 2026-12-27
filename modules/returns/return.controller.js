const asyncHandler = require('../../utils/asyncHandler');
const ApiResponse = require('../../utils/apiResponse');
const {
    createReturnRequestService,
    getMyReturnRequestsService,
} = require('./return.service');

const createReturnRequest = asyncHandler(async (req, res) => {
    const returnRequest = await createReturnRequestService(req.user.userId, req.params.id, req.body);
    res.status(201).json(
        new ApiResponse(201, 'Return request submitted successfully', { returnRequest })
    );
});

const getMyReturnRequests = asyncHandler(async (req, res) => {
    const returns = await getMyReturnRequestsService(req.user.userId);
    res.status(200).json(
        new ApiResponse(200, 'Return requests fetched successfully', { returns })
    );
});

module.exports = {
    createReturnRequest,
    getMyReturnRequests,
};
