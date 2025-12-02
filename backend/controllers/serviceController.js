// controllers/serviceController.js
const { PrismaClient } = require('@prisma/client');
const { validateService } = require('../utils/validators');
const { uploadToCloudinary } = require('../utils/helpers');

const prisma = new PrismaClient();

class ServiceController {
  async createService(req, res) {
    try {
      const { error } = validateService(req.body);
      if (error) {
        return res.status(400).json({ error: error.details[0].message });
      }

      const providerId = req.user.id;
      const {
        title,
        description,
        category,
        subcategory,
        price,
        duration,
        location,
        availability,
        tags
      } = req.body;

      // Upload images if provided
      let images = [];
      if (req.files && req.files.length > 0) {
        for (const file of req.files) {
          const result = await uploadToCloudinary(file.buffer);
          images.push(result.secure_url);
        }
      }

      const service = await prisma.service.create({
        data: {
          title,
          description,
          category,
          subcategory,
          price: parseFloat(price),
          duration: parseInt(duration),
          location,
          availability: availability || 'WEEKDAYS',
          tags: tags ? JSON.parse(tags) : [],
          images,
          providerId,
          isActive: true,
          rating: 0,
          totalBookings: 0
        }
      });

      res.status(201).json({
        success: true,
        data: service
      });

    } catch (error) {
      console.error('Create service error:', error);
      res.status(500).json({ error: 'Failed to create service' });
    }
  }

  async getServices(req, res) {
    try {
      const {
        category,
        location,
        minPrice,
        maxPrice,
        rating,
        page = 1,
        limit = 10,
        sortBy = 'createdAt',
        sortOrder = 'desc'
      } = req.query;

      const skip = (page - 1) * limit;

      const where = {
        isActive: true
      };

      if (category) where.category = category;
      if (location) where.location = { contains: location, mode: 'insensitive' };
      if (minPrice || maxPrice) {
        where.price = {};
        if (minPrice) where.price.gte = parseFloat(minPrice);
        if (maxPrice) where.price.lte = parseFloat(maxPrice);
      }
      if (rating) where.rating = { gte: parseFloat(rating) };

      const services = await prisma.service.findMany({
        where,
        include: {
          provider: {
            select: {
              id: true,
              name: true,
              rating: true,
              totalJobs: true
            }
          }
        },
        skip,
        take: parseInt(limit),
        orderBy: {
          [sortBy]: sortOrder
        }
      });

      const total = await prisma.service.count({ where });

      res.json({
        success: true,
        data: services,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit)
        }
      });

    } catch (error) {
      console.error('Get services error:', error);
      res.status(500).json({ error: 'Failed to get services' });
    }
  }

  async getServiceById(req, res) {
    try {
      const { id } = req.params;

      const service = await prisma.service.findUnique({
        where: { id },
        include: {
          provider: {
            select: {
              id: true,
              name: true,
              bio: true,
              rating: true,
              totalJobs: true,
              joinedAt: true
            }
          },
          reviews: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  avatar: true
                }
              }
            },
            orderBy: { createdAt: 'desc' },
            take: 10
          }
        }
      });

      if (!service) {
        return res.status(404).json({ error: 'Service not found' });
      }

      res.json({
        success: true,
        data: service
      });

    } catch (error) {
      console.error('Get service error:', error);
      res.status(500).json({ error: 'Failed to get service' });
    }
  }

  async updateService(req, res) {
    try {
      const { id } = req.params;
      const providerId = req.user.id;

      // Check ownership
      const service = await prisma.service.findUnique({
        where: { id }
      });

      if (!service) {
        return res.status(404).json({ error: 'Service not found' });
      }

      if (service.providerId !== providerId) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      const updates = req.body;
      if (updates.price) updates.price = parseFloat(updates.price);
      if (updates.duration) updates.duration = parseInt(updates.duration);

      const updatedService = await prisma.service.update({
        where: { id },
        data: updates
      });

      res.json({
        success: true,
        data: updatedService
      });

    } catch (error) {
      console.error('Update service error:', error);
      res.status(500).json({ error: 'Failed to update service' });
    }
  }

  async deleteService(req, res) {
    try {
      const { id } = req.params;
      const providerId = req.user.id;

      // Check ownership
      const service = await prisma.service.findUnique({
        where: { id }
      });

      if (!service) {
        return res.status(404).json({ error: 'Service not found' });
      }

      if (service.providerId !== providerId) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      // Soft delete
      await prisma.service.update({
        where: { id },
        data: { isActive: false }
      });

      res.json({
        success: true,
        message: 'Service deleted successfully'
      });

    } catch (error) {
      console.error('Delete service error:', error);
      res.status(500).json({ error: 'Failed to delete service' });
    }
  }

  async getProviderServices(req, res) {
    try {
      const providerId = req.user.id;

      const services = await prisma.service.findMany({
        where: { providerId },
        include: {
          bookings: {
            where: {
              status: {
                in: ['PAYMENT_HELD', 'ACCEPTED', 'COMPLETED']
              }
            },
            select: {
              id: true,
              status: true,
              amount: true,
              createdAt: true
            }
          }
        }
      });

      res.json({
        success: true,
        data: services
      });

    } catch (error) {
      console.error('Get provider services error:', error);
      res.status(500).json({ error: 'Failed to get services' });
    }
  }
}

module.exports = new ServiceController();