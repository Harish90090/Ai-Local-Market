// utils/notifications.js
const nodemailer = require('nodemailer');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

// Email transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: true,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

const sendEmail = async (to, subject, html) => {
  try {
    const info = await transporter.sendMail({
      from: `"Local Service Marketplace" <${process.env.SMTP_FROM}>`,
      to,
      subject,
      html
    });

    console.log('Email sent:', info.messageId);
    return true;
  } catch (error) {
    console.error('Email error:', error);
    return false;
  }
};

const sendWelcomeEmail = async (email, name) => {
  const subject = 'Welcome to Local Service Marketplace!';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>Welcome to Local Service Marketplace, ${name}! 🎉</h2>
      <p>We're excited to have you join our community of service providers and customers.</p>
      <p>Get started by:</p>
      <ul>
        <li>Browsing services in your area</li>
        <li>Booking your first service</li>
        <li>Completing your profile</li>
      </ul>
      <p>If you have any questions, feel free to contact our support team.</p>
      <br>
      <p>Best regards,<br>The Local Service Marketplace Team</p>
    </div>
  `;

  return sendEmail(email, subject, html);
};

const sendBookingConfirmation = async (booking, user) => {
  const subject = 'Your Booking is Confirmed!';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>Booking Confirmed! ✅</h2>
      <p>Hi ${user.name}, your booking has been confirmed.</p>
      
      <div style="background: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
        <h3>Booking Details</h3>
        <p><strong>Service:</strong> ${booking.service.title}</p>
        <p><strong>Date:</strong> ${new Date(booking.scheduledDate).toLocaleString()}</p>
        <p><strong>Amount:</strong> ₹${booking.amount}</p>
        <p><strong>Address:</strong> ${booking.address}</p>
        <p><strong>Status:</strong> ${booking.status}</p>
      </div>
      
      <p>You can track your booking status in your dashboard.</p>
      <br>
      <p>Thank you for choosing Local Service Marketplace!</p>
    </div>
  `;

  return sendEmail(user.email, subject, html);
};

const sendNotification = async ({ userId, type, title, message, data }) => {
  try {
    // Store in database
    await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        data: data || {},
        isRead: false
      }
    });

    // Send email for important notifications
    if (type === 'BOOKING_ACCEPTED' || type === 'SERVICE_COMPLETED') {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, name: true }
      });

      if (user) {
        await sendEmail(user.email, title, `
          <div style="font-family: Arial, sans-serif;">
            <h2>${title}</h2>
            <p>${message}</p>
            ${data ? `<p>Details: ${JSON.stringify(data)}</p>` : ''}
          </div>
        `);
      }
    }

    // TODO: Implement push notifications

    return true;
  } catch (error) {
    console.error('Send notification error:', error);
    return false;
  }
};

module.exports = {
  sendEmail,
  sendWelcomeEmail,
  sendBookingConfirmation,
  sendNotification
};