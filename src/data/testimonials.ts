export interface CustomerTestimonial {
  id: string;
  authorName: string;
  businessName: string;
  segment: string;
  city?: string;
  quote: string;
  date?: string;
}

/**
 * Adicione aqui apenas depoimentos reais e autorizados por lojistas clientes da UP Vendas.
 * Mantenha vazio enquanto não houver relatos reais autorizados para publicação.
 */
export const REAL_TESTIMONIALS: CustomerTestimonial[] = [];
