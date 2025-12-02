// controllers/bookingController.js
const { PrismaClient } = require('@prisma/client');
const { validateBooking } = require('../utils/validators');
const { sendNotification } = require('../utils/notifications');

const prisma = new PrismaClient();

class BookingController {
  async createBooking(req, res) {
    try {
      const { error } = validateBooking(req.body);
      if (error) {
        return res.status(400).json({ error: error.details[0].message });
      }

      const customerId = req.user.id;
      const {
        serviceId,
        scheduledDate,
        address,
        notes,
        specialRequirements
      } = req.body;

      // Get service details
      const service = await prisma.service.findUnique({
        where: { id: serviceId },
        include: { provider: true }
      });

      if (!service || !service.isActive) {
        return res.status(404).json({ error: 'Service not available' });
      }

      // Check provider availability (simplified)
      const conflictingBooking = await prisma.booking.findFirst({
        where: {
          serviceId,
          scheduledDate: new Date(scheduledDate),
          status: {
            in: ['ACCEPTED', 'PAYMENT_HELD', 'SCHEDULED']
          }
        }
      });

      if (conflictingBooking) {
        return res.status(400).json({
          error: 'Provider is not available at this time'
        });
      }

      const booking = await prisma.booking.create({
        data: {
          serviceId,
          customerId,
          scheduledDate: new Date(scheduledDate),
          address,
          notes,
          specialRequirements: specialRequirements || [],
          amount: service.price,
          status: 'PENDING',
          providerId: service.providerId
        },
        include: {
          service: true,
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true
            }
          }
        }
      });

      // Notify provider
      await sendNotification({
        userId: service.providerId,
        type: 'NEW_BOOKING',
        title: 'New Booking Request',
        message: `You have a new booking request for ${service.title}`,
        data: { bookingId: booking.id }
      });

      res.status(201).json({
        success: true,
        data: booking
      });

    } catch (error) {
      console.error('Create booking error:', error);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  }

  async getBookings(req, res) {
    try {
      const userId = req.user.id;
      const { status, type, page = 1, limit = 10 } = req.query;
      const skip = (page - 1) * limit;

      const where = {};

      if (type === 'customer') {
        where.customerId = userId;
      } else if (type === 'provider') {
        where.providerId = userId;
      } else {
        where.OR = [
          { customerId: userId },
          { providerId: userId }
        ];
      }

      if (status) where.status = status;

      const bookings = await prisma.booking.findMany({
        where,
        include: {
          service: {
            select: {
              id: true,
              title: true,
              category: true,
              images: true
            }
          },
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true
            }
          },
          provider: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true
            }
          },
          review: true
        },
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: 'desc' }
      });

      const total = await prisma.booking.count({ where });

      res.json({
        success: true,
        data: bookings,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit)
        }
      });

    } catch (error) {
      console.error('Get bookings error:', error);
      res.status(500).json({ error: 'Failed to get bookings' });
    }
  }

  async getBookingById(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: {
          service: {
            include: {
              provider: {
                select: {
                  id: true,
                  name: true,
                  bio: true,
                  rating: true,
                  totalJobs: true
                }
              }
            }
          },
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true
            }
          },
          provider: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatar: true
            }
          },
          review: true,
          transactions: true
        }
      });

      if (!booking) {
        return res.status(404).json({ error: 'Booking not found' });
      }

      // Check authorization
      if (booking.customerId !== userId && booking.providerId !== userId) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      res.json({
        success: true,
        data: booking
      });

    } catch (error) {
      console.error('Get booking error:', error);
      res.status(500).json({ error: 'Failed to get booking' });
    }
  }

  async updateBookingStatus(req, res) {
    try {
      const { id } = req.params;
      const { status } = req.body;
      const userId = req.user.id;

      const validStatuses = ['ACCEPTED', 'REJECTED', 'CANCELLED', 'IN_PROGRESS', 'COMPLETED'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: {
          customer: true,
          provider: true,
          service: true
        }
      });

      if (!booking) {
        return res.status(404).json({ error: 'Booking not found' });
      }

      // Authorization checks
      if (status === 'ACCEPTED' || status === 'REJECTED' || status === 'IN_PROGRESS') {
        if (booking.providerId !== userId) {
          return res.status(403).json({ error: 'Only provider can update this status' });
        }
      }

      if (status === 'CANCELLED') {
        if (booking.customerId !== userId && booking.providerId !== userId) {
          return res.status(403).json({ error: 'Not authorized' });
        }
      }

      // Status transition validation
      const validTransitions = {
        PENDING: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
        PAYMENT_HELD: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
        ACCEPTED: ['IN_PROGRESS', 'CANCELLED'],
        IN_PROGRESS: ['COMPLETED', 'CANCELLED']
      };

      if (!validTransitions[booking.status]?.includes(status)) {
        return res.status(400).json({
          error: `Cannot change status from ${booking.status} to ${status}`
        });
      }

      const updatedBooking = await prisma.booking.update({
        where: { id },
        data: { status },
        include: {
          customer: {
            select: { id: true, name: true, email: true }
          },
          provider: {
            select: { id: true, name: true, email: true }
          }
        }
      });

      // Send notifications
      const notificationData = {
        bookingId: booking.id,
        serviceTitle: booking.service.title,
        status: status
      };

      if (status === 'ACCEPTED') {
        await sendNotification({
          userId: booking.customerId,
          type: 'BOOKING_ACCEPTED',
          title: 'Booking Accepted',
          message: `Your booking for ${booking.service.title} has been accepted`,
          data: notificationData
        });
      }

      if (status === 'COMPLETED') {
        await sendNotification({
          userId: booking.customerId,
          type: 'SERVICE_COMPLETED',
          title: 'Service Completed',
          message: `Your service ${booking.service.title} has been completed`,
          data: notificationData
        });
      }

      res.json({
        success: true,
        data: updatedBooking
      });

    } catch (error) {
      console.error('Update booking status error:', error);
      res.status(500).json({ error: 'Failed to update booking status' });
    }
  }

  async cancelBooking(req, res) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { reason } = req.body;

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: {
          customer: true,
          provider: true,
          service: true
        }
      });

      if (!booking) {
        return res.status(404).json({ error: 'Booking not found' });
      }

      // Check authorization
      if (booking.customerId !== userId && booking.providerId !== userId) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      // Check if cancellation is allowed
      const hoursUntilBooking = Math.abs(
        new Date(booking.scheduledDate) - new Date()
      ) / 36e5;

      let cancellationFee = 0;
      if (hoursUntilBooking < 24 && booking.status === 'ACCEPTED') {
        cancellationFee = booking.amount * 0.1; // 10% cancellation fee
      }

      const updatedBooking = await prisma.booking.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          cancellationReason: reason,
          cancellationFee,
          cancelledAt: new Date(),
          cancelledBy: userId
        }
      });

      // Refund logic if payment was held
      if (booking.status === 'PAYMENT_HELD') {
        // Initiate refund via Razorpay
        // await initiateRefund(booking.razorpayPaymentId, booking.amount - cancellationFee);
      }

      // Notify other party
      const notifyUserId = booking.customerId === userId 
        ? booking.providerId 
        : booking.customerId;

      await sendNotification({
        userId: notifyUserId,
        type: 'BOOKING_CANCELLED',
        title: 'Booking Cancelled',
        message: `Booking for ${booking.service.title} has been cancelled`,
        data: {
          bookingId: booking.id,
          reason: reason,
          cancelledBy: userId === booking.customerId ? 'customer' : 'provider'
        }
      });

      res.json({
        success: true,
        data: updatedBooking,
        cancellationFee,
        message: cancellationFee > 0 
          ? `Booking cancelled with a fee of ₹${cancellationFee}`
          : 'Booking cancelled successfully'
      });

    } catch (error) {
      console.error('Cancel booking error:', error);
      res.status(500).json({ error: 'Failed to cancel booking' });
    }
  }
}

module.exports = new BookingController();