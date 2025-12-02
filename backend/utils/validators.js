// utils/validators.js
const Joi = require('joi');

const validateRegister = (data) => {
  const schema = Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().min(6).required(),
    name: Joi.string().min(2).max(50).required(),
    phone: Joi.string().pattern(/^[0-9]{10}$/).required(),
    role: Joi.string().valid('CUSTOMER', 'PROVIDER', 'ADMIN'),
    profileType: Joi.string().valid('CUSTOMER', 'PROVIDER')
  });

  return schema.validate(data);
};

const validateLogin = (data) => {
  const schema = Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().required()
  });

  return schema.validate(data);
};

const validateService = (data) => {
  const schema = Joi.object({
    title: Joi.string().min(5).max(100).required(),
    description: Joi.string().min(10).max(1000).required(),
    category: Joi.string().required(),
    subcategory: Joi.string(),
    price: Joi.number().min(0).required(),
    duration: Joi.number().min(1).required(),
    location: Joi.string().required(),
    availability: Joi.string(),
    tags: Joi.string()
  });

  return schema.validate(data);
};

const validateBooking = (data) => {
  const schema = Joi.object({
    serviceId: Joi.string().required(),
    scheduledDate: Joi.date().greater('now').required(),
    address: Joi.string().required(),
    notes: Joi.string().max(500),
    specialRequirements: Joi.string()
  });

  return schema.validate(data);
};

module.exports = {
  validateRegister,
  validateLogin,
  validateService,
  validateBooking
};