import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const DOCUPIPE_UPLOAD_URL = 'https://app.docupipe.ai/document'
const DOCUPIPE_STANDARDIZATION_URL = 'https://app.docupipe.ai/standardization'
const WORKFLOW_ID = 'mtWmnRZ2'

function generateRequestId(): string {
  return crypto.randomUUID().substring(0, 8)
}

function log(requestId: string, level: string, message: string) {
  console.log(`[${new Date().toISOString()}] [${requestId}] [${level}] ${message}`)
}

function cleanBase64(base64: string | undefined): string {
  if (!base64 || typeof base64 !== 'string') return ''
  return base64.includes(',') ? base64.split(',')[1] : base64
}

async function uploadToDocuPipe(base64Data: string, filename: string, apiKey: string, requestId: string): Promise<{ documentId: string, standardizationId?: string }> {
  log(requestId, 'INFO', '📤 Uploading to DocuPipe...')
  
  const response = await fetch(DOCUPIPE_UPLOAD_URL, {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'X-API-Key': apiKey
    },
    body: JSON.stringify({
      document: {
        file: {
          contents: base64Data,
          filename: filename
        }
      },
      parseVersion: 3,
      dataset: 'invoices',
      workflowId: WORKFLOW_ID
    })
  })

  if (!response.ok) {
    throw new Error(`Upload failed: ${response.status}`)
  }

  const result = await response.json()
  log(requestId, 'SUCCESS', '✅ Uploaded to DocuPipe')
  
  return {
    documentId: result.documentId,
    standardizationId: result.workflowResponse?.standardizeStep?.standardizationIds?.[0]
  }
}

async function getStandardizationResults(standardizationId: string, apiKey: string, requestId: string): Promise<any> {
  log(requestId, 'INFO', '🔄 Polling standardization...')
  
  const maxRetries = 15
  const pollInterval = 1000
  
  for (let i = 0; i < maxRetries; i++) {
    const response = await fetch(`${DOCUPIPE_STANDARDIZATION_URL}/${standardizationId}`, {
      method: 'GET',
      headers: {
        'accept': 'application/json',
        'X-API-Key': apiKey
      }
    })

    if (response.ok) {
      const result = await response.json()
      if (result.data) {
        log(requestId, 'SUCCESS', '✅ Standardization complete')
        return result.data
      }
    }
    
    await new Promise(resolve => setTimeout(resolve, pollInterval))
  }
  
  throw new Error('Standardization timeout')
}

serve(async (req: Request) => {
  const requestId = generateRequestId()
  log(requestId, 'INFO', '🚀 Starting OCR processing')

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  try {
    const docuPipeApiKey = Deno.env.get('DOCUPIPE_API_KEY')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!docuPipeApiKey) {
      return new Response(JSON.stringify({ error: 'Missing API key' }), { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const body = await req.json()
    
    if (!body.imageBase64) {
      return new Response(JSON.stringify({ error: 'Missing imageBase64' }), { 
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Extraction without userId remains available to the legacy caller.
    // Saving products requires the authenticated user to match body.userId.
    let authenticatedUserId: string | null = null
    if (body.userId !== undefined && body.userId !== null) {
      const authHeader = req.headers.get('Authorization') ?? ''
      const tokenMatch = authHeader.match(/^Bearer\s+(\S+)$/i)
      if (!tokenMatch || !supabaseUrl || !supabaseServiceKey) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      const authClient = createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
      const { data: authData, error: authError } = await authClient.auth.getUser(tokenMatch[1])
      if (authError || !authData.user || authData.user.id !== body.userId) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }
      authenticatedUserId = authData.user.id
    }

    const cleanB64 = cleanBase64(body.imageBase64)
    const startTime = Date.now()

    // Upload to DocuPipe
    const { documentId, standardizationId } = await uploadToDocuPipe(cleanB64, '/images/Invoice.jpg', docuPipeApiKey, requestId)

    if (!standardizationId) {
      throw new Error('No standardization ID received')
    }

    // Get standardization results
    const data = await getStandardizationResults(standardizationId, docuPipeApiKey, requestId)

    const processingTime = Math.round((Date.now() - startTime) / 1000)

    // Extract data directly from DocuPipe response
    const supplierAddress = data.supplier_address || {}
    const addressFull = [
      supplierAddress.street,
      supplierAddress.city,
      supplierAddress.postalCode,
      supplierAddress.region
    ].filter(p => p).join(', ')

    const products = (data.products || []).map((p: any) => ({
      code: p.code || '',
      description: p.description || '',
      quantity: parseFloat(p.quantity || 0),
      quantity_unit: p.quantity_unit || 'U',
      unit_price: parseFloat(p.unit_price || 0),
      discount: parseFloat(p.discount || 0),
      vat_rate: parseFloat(p.vat_rate || 0),
      total_price: parseFloat(p.total_price || 0),
      lot_number: p.lot_number || ''
    }))

    const finalResult = {
      success: true,
      data: {
        requestId,
        invoice_number: data.invoice_number || `INV-${Date.now()}`,
        date: data.invoice_date || data.date || new Date().toISOString().split('T')[0],
        supplier: {
          name: data.supplier_name || 'Unknown',
          email: data.supplier_email || '',
          phone: data.supplier_phone || '',
          address: addressFull,
          vat_number: data.supplier_vat_number || '',
          tax_id: data.supplier_tax_id || ''
        },
        products,
        total_amount: parseFloat(data.total_amount || 0),
        subtotal: parseFloat(data.subtotal || 0),
        vat_amount: (data.tax_breakdown || []).reduce((sum: number, t: any) => sum + parseFloat(t.tax_amount || 0), 0),
        currency: data.currency || 'EUR',
        processing_time: processingTime,
        document_id: documentId
      }
    }

    log(requestId, 'SUCCESS', `🎉 Processed ${products.length} products in ${processingTime}s`)

    // Save to database
    if (supabaseUrl && supabaseServiceKey && body.userId && authenticatedUserId && products.length > 0) {
      try {
        const supabase = createClient(supabaseUrl, supabaseServiceKey)
        
        const productsToInsert = products.map((product: any) => ({
          user_id: authenticatedUserId,
          name: product.description,
          unit: product.quantity_unit,
          unit_price: product.unit_price,
          discounted_price: product.unit_price * (1 - product.discount / 100),
          discount_amount: product.unit_price * product.discount / 100,
          discount_percent: product.discount,
          vat_rate: product.vat_rate,
          currency: finalResult.data.currency,
          category: 'Generico',
          sku: product.code,
          price: product.unit_price,
          ocr_data: { 
            method: 'docupipe_workflow',
            processing_time: processingTime,
            invoice_number: finalResult.data.invoice_number,
            supplier_name: finalResult.data.supplier.name,
            date: finalResult.data.date,
            code: product.code,
            quantity: product.quantity,
            lot_number: product.lot_number,
            document_id: documentId
          },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }))

        await supabase.from('products').insert(productsToInsert)
        log(requestId, 'SUCCESS', `✅ Saved ${products.length} products to DB`)
      } catch (dbError) {
        log(requestId, 'ERROR', '❌ Database error')
      }
    }

    return new Response(JSON.stringify(finalResult), { 
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (error: any) {
    log(requestId, 'ERROR', `💥 ${error.message}`)
    
    return new Response(JSON.stringify({ 
      success: false, 
      error: error.message,
      requestId
    }), { 
      status: 500, 
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
