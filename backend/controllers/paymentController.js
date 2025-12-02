// backend/controllers/paymentController.js
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Initialize Razorpay with test credentials
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

class PaymentController {
  // Step 1: Create booking and payment order
  async createBookingOrder(req, res) {
    try {
      const { serviceId, customerId, scheduledDate } = req.body;
      
      // 1. Get service details
      const service = await prisma.service.findUnique({
        where: { id: serviceId },
        include: { provider: true }
      });
      
      if (!service) {
        return res.status(404).json({ error: 'Service not found' });
      }
      
      // 2. Create Razorpay order (amount in paise)
      const razorpayOrder = await razorpay.orders.create({
        amount: Math.round(service.price * 100), // Convert to paise
        currency: 'INR',
        receipt: `booking_${Date.now()}`,
        notes: {
          serviceId,
          customerId,
          providerId: service.providerId
        }
      });
      
      // 3. Create booking record in database
      const booking = await prisma.booking.create({
        data: {
          serviceId,
          customerId,
          scheduledDate: new Date(scheduledDate),
          amount: service.price,
          status: 'PENDING',
          razorpayOrderId: razorpayOrder.id
        }
      });
      
      res.json({
        success: true,
        order: razorpayOrder,
        bookingId: booking.id
      });
      
    } catch (error) {
      console.error('Error creating booking order:', error);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  }
  
  // Step 2: Verify payment and hold funds
  async verifyPayment(req, res) {
    try {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId } = req.body;
      
      // Verify payment signature
      const body = razorpay_order_id + "|" + razorpay_payment_id;
      const expectedSignature = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
        .update(body.toString())
        .digest('hex');
      
      if (expectedSignature !== razorpay_signature) {
        return res.status(400).json({ error: 'Invalid payment signature' });
      }
      
      // Update booking status to PAYMENT_HELD (funds held in escrow)
      const booking = await prisma.booking.update({
        where: { id: bookingId },
        data: {
          status: 'PAYMENT_HELD',
          razorpayPaymentId: razorpay_payment_id
        },
        include: {
          service: {
            include: { provider: true }
          }
        }
      });
      
      // Here you would typically hold funds in Razorpay Route
      // For Razorpay Route, you'd create a transfer entity to hold funds
      // await razorpay.transfers.create({
      //   account: 'acc_route_account_id', // Your route account
      //   amount: Math.round(booking.amount * 100),
      //   currency: 'INR',
      //   linked_account_notes: [bookingId]
      // });
      
      // Notify provider
      // sendNotification(booking.service.providerId, 'New booking received');
      
      res.json({
        success: true,
        message: 'Payment verified and held successfully',
        booking
      });
      
    } catch (error) {
      console.error('Error verifying payment:', error);
      res.status(500).json({ error: 'Payment verification failed' });
    }
  }
  
  // Step 3: Provider accepts booking
  async acceptBooking(req, res) {
    try {
      const { bookingId, providerId } = req.body;
      
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { service: true }
      });
      
      if (booking.service.providerId !== providerId) {
        return res.status(403).json({ error: 'Not authorized' });
      }
      
      if (booking.status !== 'PAYMENT_HELD') {
        return res.status(400).json({ error: 'Invalid booking status' });
      }
      
      // Update status to ACCEPTED
      const updatedBooking = await prisma.booking.update({
        where: { id: bookingId },
        data: { status: 'ACCEPTED' }
      });
      
      // Notify customer
      // sendNotification(booking.customerId, 'Provider accepted your booking');
      
      res.json({
        success: true,
        message: 'Booking accepted',
        booking: updatedBooking
      });
      
    } catch (error) {
      console.error('Error accepting booking:', error);
      res.status(500).json({ error: 'Failed to accept booking' });
    }
  }
  
  // Step 4: Complete service and release payment to provider
  async completeService(req, res) {
    try {
      const { bookingId, customerId } = req.body;
      
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          service: {
            include: { provider: true }
          }
        }
      });
      
      if (booking.customerId !== customerId) {
        return res.status(403).json({ error: 'Not authorized' });
      }
      
      if (booking.status !== 'ACCEPTED') {
        return res.status(400).json({ error: 'Booking must be accepted first' });
      }
      
      // 1. Update booking status
      const updatedBooking = await prisma.booking.update({
        where: { id: bookingId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date()
        }
      });
      
      // 2. Find or create provider's wallet
      let wallet = await prisma.wallet.findUnique({
        where: { providerId: booking.service.providerId }
      });
      
      if (!wallet) {
        wallet = await prisma.wallet.create({
          data: {
            providerId: booking.service.providerId,
            balance: 0
          }
        });
      }
      
      // Calculate platform commission (e.g., 15%)
      const commissionRate = 0.15;
      const platformCommission = booking.amount * commissionRate;
      const providerEarnings = booking.amount - platformCommission;
      
      // 3. Credit provider's wallet
      await prisma.$transaction([
        // Update wallet balance
        prisma.wallet.update({
          where: { id: wallet.id },
          data: { 
            balance: { increment: providerEarnings }
          }
        }),
        
        // Create transaction record
        prisma.transaction.create({
          data: {
            walletId: wallet.id,
            bookingId: booking.id,
            amount: providerEarnings,
            type: 'CREDIT',
            status: 'COMPLETED'
          }
        })
      ]);
      
      // 4. RELEASE FUNDS: Transfer from escrow to provider's bank via Razorpay Payouts
      // In production, you would call Razorpay Payouts API here:
      // await razorpay.payouts.create({
      //   account_number: 'provider_bank_account',
      //   amount: Math.round(providerEarnings * 100),
      //   currency: 'INR',
      //   mode: 'NEFT', // or IMPS, UPI, etc.
      //   purpose: 'payout',
      //   fund_account_id: 'provider_fund_account_id'
      // });
      
      res.json({
        success: true,
        message: 'Service completed and payment released',
        earnings: providerEarnings,
        commission: platformCommission,
        walletBalance: wallet.balance + providerEarnings
      });
      
    } catch (error) {
      console.error('Error completing service:', error);
      res.status(500).json({ error: 'Failed to complete service' });
    }
  }
  
  // Provider withdraws from wallet
  async withdrawFromWallet(req, res) {
    try {
      const { providerId, amount } = req.body;
      
      const wallet = await prisma.wallet.findUnique({
        where: { providerId }
      });
      
      if (!wallet || wallet.balance < amount) {
        return res.status(400).json({ error: 'Insufficient balance' });
      }
      
      // 1. Debit wallet
      await prisma.$transaction([
        prisma.wallet.update({
          where: { id: wallet.id },
          data: { balance: { decrement: amount } }
        }),
        
        prisma.transaction.create({
          data: {
            walletId: wallet.id,
            amount: amount,
            type: 'DEBIT',
            status: 'PENDING' // Will update to COMPLETED when Razorpay payout succeeds
          }
        })
      ]);
      
      // 2. Initiate bank transfer via Razorpay Payouts
      // This requires the provider to have linked their bank account first
      // const payout = await razorpay.payouts.create({
      //   account_number: 'provider_bank_account',
      //   amount: Math.round(amount * 100),
      //   currency: 'INR',
      //   mode: 'NEFT',
      //   purpose: 'payout'
      // });
      
      res.json({
        success: true,
        message: 'Withdrawal initiated',
        newBalance: wallet.balance - amount
      });
      
    } catch (error) {
      console.error('Error withdrawing from wallet:', error);
      res.status(500).json({ error: 'Withdrawal failed' });
    }
  }
}

module.exports = new PaymentController();