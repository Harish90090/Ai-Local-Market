// backend/controllers/aiController.js
const { GoogleGenerativeAI } = require('@google/generative-ai');
const prisma = require('@prisma/client');

class AIController {
  constructor() {
    this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    this.model = this.genAI.getGenerativeModel({ model: 'gemini-pro-vision' });
    
    // Service categories for classification
    this.serviceCategories = [
      'Electrical Repair',
      'Plumbing',
      'Carpentry',
      'Painting',
      'Cleaning',
      'Tutoring',
      'Beauty Services',
      'Fitness Training',
      'Home Repair',
      'Automotive'
    ];
  }
  
  // Analyze service image and suggest category
  async analyzeServiceImage(imageBuffer, serviceTitle = '') {
    try {
      // Convert buffer to base64 for Gemini
      const base64Image = imageBuffer.toString('base64');
      
      const prompt = `
        Analyze this service image and suggest the most appropriate category.
        
        Available categories: ${this.serviceCategories.join(', ')}
        
        Service title: "${serviceTitle}"
        
        Return a JSON object with:
        1. "category": The best matching category
        2. "confidence": Confidence score 0-1
        3. "suggestedTitle": Improved service title
        4. "suggestedDescription": Professional description
        5. "tags": 3-5 relevant tags
        
        Example response:
        {
          "category": "Electrical Repair",
          "confidence": 0.92,
          "suggestedTitle": "Professional Electrical Socket Installation",
          "suggestedDescription": "Expert installation of electrical sockets with safety compliance checks and clean finishing.",
          "tags": ["electrician", "socket", "installation", "safety"]
        }
      `;
      
      const result = await this.model.generateContent([
        prompt,
        {
          inlineData: {
            mimeType: 'image/jpeg',
            data: base64Image
          }
        }
      ]);
      
      const response = await result.response;
      const text = response.text();
      
      // Extract JSON from response (Gemini might add markdown)
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('Invalid AI response format');
      }
      
      const aiSuggestion = JSON.parse(jsonMatch[0]);
      
      // Validate category
      if (!this.serviceCategories.includes(aiSuggestion.category)) {
        aiSuggestion.category = 'Home Repair'; // Default fallback
        aiSuggestion.confidence = 0.5;
      }
      
      return aiSuggestion;
      
    } catch (error) {
      console.error('AI analysis error:', error);
      return {
        category: 'Home Repair',
        confidence: 0.5,
        suggestedTitle: serviceTitle || 'Professional Service',
        suggestedDescription: 'High-quality service provided by experienced professional.',
        tags: ['professional', 'service']
      };
    }
  }
  
  // Match service requests to providers
  async matchRequestToProviders(userRequest) {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const textModel = genAI.getGenerativeModel({ model: 'gemini-pro' });
    
    const prompt = `
      Analyze this service request and extract key matching criteria:
      
      User Request: "${userRequest}"
      
      Return JSON with:
      - primaryCategory: Main service category
      - secondaryCategories: Other relevant categories (array)
      - keywords: Important keywords for search (array)
      - urgencyLevel: "low", "medium", or "high"
      - estimatedComplexity: "simple", "moderate", or "complex"
      
      Focus on practical service matching for a local marketplace.
    `;
    
    try {
      const result = await textModel.generateContent(prompt);
      const response = await result.response;
      const text = response.text();
      
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('Invalid AI response format');
      }
      
      return JSON.parse(jsonMatch[0]);
      
    } catch (error) {
      console.error('AI matching error:', error);
      return {
        primaryCategory: 'Home Repair',
        secondaryCategories: [],
        keywords: userRequest.toLowerCase().split(' ').slice(0, 5),
        urgencyLevel: 'medium',
        estimatedComplexity: 'moderate'
      };
    }
  }
}

module.exports = new AIController();