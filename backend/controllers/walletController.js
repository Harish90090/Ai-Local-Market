// controllers/walletController.js
const { PrismaClient } = require('@prisma/client');
const Razorpay = require('razorpay');

const prisma = new PrismaClient();
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

class WalletController {
  async getWallet(req, res) {
    try {
      const userId = req.user.id;

      const wallet = await prisma.wallet.findUnique({
        where: { providerId: userId },
        include: {
          transactions: {
            orderBy: { createdAt: 'desc' },
            take: 20,
            include: {
              booking: {
                select: {
                  id: true,
                  service: {
                    select: {
                      title: true,
                      category: true
                    }
                  }
                }
              }
            }
          }
        }
      });

      if (!wallet) {
        return res.status(404).json({ error: 'Wallet not found' });
      }

      // Calculate pending and available balance
      const pendingWithdrawals = await prisma.transaction.aggregate({
        where: {
          walletId: wallet.id,
          type: 'DEBIT',
          status: 'PENDING'
        },
        _sum: {
          amount: true
        }
      });

      const pendingAmount = pendingWithdrawals._sum.amount || 0;

      res.json({
        success: true,
        data: {
          ...wallet,
          availableBalance: wallet.balance - pendingAmount,
          pendingWithdrawals: pendingAmount
        }
      });

    } catch (error) {
      console.error('Get wallet error:', error);
      res.status(500).json({ error: 'Failed to get wallet' });
    }
  }

  async getTransactions(req, res) {
    try {
      const userId = req.user.id;
      const { type, status, startDate, endDate, page = 1, limit = 20 } = req.query;
      const skip = (page - 1) * limit;

      const wallet = await prisma.wallet.findUnique({
        where: { providerId: userId }
      });

      if (!wallet) {
        return res.status(404).json({ error: 'Wallet not found' });
      }

      const where = { walletId: wallet.id };

      if (type) where.type = type;
      if (status) where.status = status;
      if (startDate || endDate) {
        where.createdAt = {};
        if (startDate) where.createdAt.gte = new Date(startDate);
        if (endDate) where.createdAt.lte = new Date(endDate);
      }

      const transactions = await prisma.transaction.findMany({
        where,
        include: {
          booking: {
            include: {
              service: {
                select: {
                  title: true,
                  category: true
                }
              },
              customer: {
                select: {
                  name: true
                }
              }
            }
          }
        },
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: 'desc' }
      });

      const total = await prisma.transaction.count({ where });

      res.json({
        success: true,
        data: transactions,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          pages: Math.ceil(total / limit)
        }
      });

    } catch (error) {
      console.error('Get transactions error:', error);
      res.status(500).json({ error: 'Failed to get transactions' });
    }
  }

  async requestWithdrawal(req, res) {
    try {
      const userId = req.user.id;
      const { amount, bankAccountId } = req.body;

      if (amount <= 0) {
        return res.status(400).json({ error: 'Invalid amount' });
      }

      const wallet = await prisma.wallet.findUnique({
        where: { providerId: userId }
      });

      if (!wallet) {
        return res.status(404).json({ error: 'Wallet not found' });
      }

      // Check minimum withdrawal
      const MIN_WITHDRAWAL = 100;
      if (amount < MIN_WITHDRAWAL) {
        return res.status(400).json({
          error: `Minimum withdrawal amount is ₹${MIN_WITHDRAWAL}`
        });
      }

      // Check available balance
      const pendingWithdrawals = await prisma.transaction.aggregate({
        where: {
          walletId: wallet.id,
          type: 'DEBIT',
          status: 'PENDING'
        },
        _sum: {
          amount: true
        }
      });

      const pendingAmount = pendingWithdrawals._sum.amount || 0;
      const availableBalance = wallet.balance - pendingAmount;

      if (amount > availableBalance) {
        return res.status(400).json({
          error: `Insufficient balance. Available: ₹${availableBalance}`
        });
      }

      // Create withdrawal request
      const transaction = await prisma.$transaction(async (prisma) => {
        // Create debit transaction
        const debitTransaction = await prisma.transaction.create({
          data: {
            walletId: wallet.id,
            amount: parseFloat(amount),
            type: 'DEBIT',
            status: 'PENDING',
            metadata: {
              bankAccountId,
              requestedAt: new Date().toISOString()
            }
          }
        });

        return debitTransaction;
      });

      // In production, you would:
      // 1. Call Razorpay Payouts API
      // 2. Update transaction status based on payout status
      // 3. Update wallet balance when payout is successful

      res.json({
        success: true,
        data: transaction,
        message: 'Withdrawal request submitted. It will be processed within 24 hours.'
      });

    } catch (error) {
      console.error('Withdrawal request error:', error);
      res.status(500).json({ error: 'Failed to request withdrawal' });
    }
  }

  async addBankAccount(req, res) {
    try {
      const userId = req.user.id;
      const { 
        accountNumber, 
        ifscCode, 
        accountHolderName,
        bankName 
      } = req.body;

      // Validate IFSC
      const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
      if (!ifscRegex.test(ifscCode)) {
        return res.status(400).json({ error: 'Invalid IFSC code' });
      }

      // In production, use Razorpay's Fund Account API
      // const fundAccount = await razorpay.fundAccount.create({
      //   account_type: 'bank_account',
      //   contact_id: 'contact_id_from_razorpay',
      //   bank_account: {
      //     name: accountHolderName,
      //     account_number: accountNumber,
      //     ifsc: ifscCode,
      //   }
      // });

      // Store in database
      const bankAccount = await prisma.bankAccount.create({
        data: {
          providerId: userId,
          accountNumber,
          ifscCode,
          accountHolderName,
          bankName,
          isVerified: false, // Would be true after Razorpay verification
          razorpayFundAccountId: 'temp_id' // Would be fundAccount.id
        }
      });

      res.json({
        success: true,
        data: bankAccount,
        message: 'Bank account added. Verification may take 1-2 business days.'
      });

    } catch (error) {
      console.error('Add bank account error:', error);
      res.status(500).json({ error: 'Failed to add bank account' });
    }
  }

  async getBankAccounts(req, res) {
    try {
      const userId = req.user.id;

      const bankAccounts = await prisma.bankAccount.findMany({
        where: { providerId: userId },
        orderBy: { isPrimary: 'desc' }
      });

      res.json({
        success: true,
        data: bankAccounts
      });

    } catch (error) {
      console.error('Get bank accounts error:', error);
      res.status(500).json({ error: 'Failed to get bank accounts' });
    }
  }
}

module.exports = new WalletController();