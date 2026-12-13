const express = require('express');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const validationMiddleware = require('../../middlewares/validation.middleware');
const USER_ROLES = require('../../constants/roles');
const {
    createSubcategorySchema,
    updateSubcategorySchema,
    updateSubcategoryStatusSchema,
    idParamSchema,
    getAllSubcategoriesSchema
} = require('../../validations/subcategories.validation');

const router = express.Router();
const {
    createSubCategory,
    getAllSubCategories,
    getSubCategoriesById,
    updateStatusSubCategoryById,
    deleteSubCategoryById,
    updateSubCategoryById
    } = require('./subcategory.controller')

router.post(
    "/",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(createSubcategorySchema),
    createSubCategory
);
//admin routes for full subcategory list & inspection (storefront uses /api/customer/subcategories)
router.get(
    "/",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(getAllSubcategoriesSchema, 'query'),
    getAllSubCategories
);
router.get(
    "/:id",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(idParamSchema, 'params'),
    getSubCategoriesById
);

router.patch(
    "/:id",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(idParamSchema, 'params'),
    validationMiddleware(updateSubcategorySchema),
    updateSubCategoryById
);

router.patch(
    "/:id/status",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(idParamSchema, 'params'),
    validationMiddleware(updateSubcategoryStatusSchema),
    updateStatusSubCategoryById
);

router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware(USER_ROLES.ADMIN),
    validationMiddleware(idParamSchema, 'params'),
    deleteSubCategoryById
);
module.exports =router;